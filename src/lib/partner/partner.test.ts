// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handlePartnerOp, rosterFor } from "./ops";
import type { FilesClient } from "@/lib/meetings/files.server";
import type { PartnerFunction, PartnerRpc } from "./service.server";
import { MAX_SKEW_MS, PARTNER_HEADERS, signPartnerRequest, verifyPartnerRequest } from "./signature";

const SECRET = "x".repeat(40);
const NOW = Date.parse("2026-11-13T18:00:00Z");

describe("partner signature", () => {
  it("matches the vector Ask Sunny's tests also check (src/features/l10/partner/partner-client.test.ts there)", () => {
    const body = '{"op":"whoami","email":"pat@example.test","nonce":"abcdefghijklmnop1234"}';
    expect(signPartnerRequest("test-secret-0123456789abcdef0123456789", "ask-sunny", "1794600000000", body)).toBe("dcd6ddcce59e3495ad4a7ac8698827d4fec6d7fcde42ea928a9b67e929f00b22");
  });

  const body = JSON.stringify({ op: "whoami", email: "pat@example.test", nonce: "n".repeat(20) });
  const ts = String(NOW);
  const good = { secret: SECRET, partnerId: "ask-sunny", timestamp: ts, signature: signPartnerRequest(SECRET, "ask-sunny", ts, body), body, now: NOW };

  it("accepts a correctly signed, fresh request", () => {
    expect(verifyPartnerRequest(good)).toBe(true);
  });

  it.each([
    ["a changed body (another email)", { body: body.replace("pat@", "lee@") }],
    ["another partner id", { partnerId: "ask-bubbles" }],
    ["a wrong secret", { secret: "y".repeat(40) }],
    ["a short secret", { secret: "short", signature: signPartnerRequest("short", "ask-sunny", ts, body) }],
    ["no signature", { signature: null }],
    ["a malformed signature", { signature: "zz" }],
    ["no timestamp", { timestamp: null }],
    ["an old timestamp", { now: NOW + MAX_SKEW_MS + 1 }],
    ["a future timestamp", { now: NOW - MAX_SKEW_MS - 1 }],
    ["a malformed partner id", { partnerId: "Ask Sunny" }],
  ])("refuses %s", (_label, change) => {
    expect(verifyPartnerRequest({ ...good, ...change })).toBe(false);
  });
});

/** A fake database: records calls, answers from a table, and refuses like the real functions for other people. */
function fakeDb(answers: Partial<Record<PartnerFunction, (args: Record<string, unknown>) => { data: unknown; error: { code: string } | null }>>) {
  const calls: [PartnerFunction, Record<string, unknown>][] = [];
  const rpc: PartnerRpc = async (fn, args) => {
    calls.push([fn, args]);
    const answer = answers[fn];
    return answer ? answer(args) : { data: null, error: { code: "42501" } };
  };
  return { rpc, calls };
}

const STC = { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", cadence: "Tuesdays · 90 min", description: "" };
const base = { email: "pat@example.test", nonce: "abcdefghijklmnop1234" };
const deps = (rpc: PartnerRpc) => ({ rpc, partnerId: "ask-sunny" });

describe("partner operations", () => {
  it("refuses an unknown operation or a malformed request before touching the database", async () => {
    const db = fakeDb({});
    expect((await handlePartnerOp({ ...base, op: "drop-everything" }, deps(db.rpc))).status).toBe(400);
    expect((await handlePartnerOp({ ...base, op: "load", key: "STC DM" }, deps(db.rpc))).status).toBe(400);
    expect((await handlePartnerOp({ op: "whoami", email: "not-an-email", nonce: base.nonce }, deps(db.rpc))).status).toBe(400);
    expect((await handlePartnerOp({ op: "whoami", email: base.email, nonce: "short" }, deps(db.rpc))).status).toBe(400);
    expect(db.calls).toEqual([]);
  });

  it("passes the email from the signed request to the database and nothing else decides access", async () => {
    const db = fakeDb({ l10_partner_load_meeting: () => ({ data: { version: 3, updated_at: "2026-11-13T17:00:00Z", data: { rocks: [] } }, error: null }) });
    const res = await handlePartnerOp({ ...base, op: "load", key: "stc-dm" }, deps(db.rpc));
    expect(res).toEqual({ status: 200, body: { ok: true, loaded: { version: 3, updatedAt: "2026-11-13T17:00:00Z", doc: { rocks: [] } } } });
    expect(db.calls).toEqual([["l10_partner_load_meeting", { p_partner: "ask-sunny", p_email: "pat@example.test", p_meeting_key: "stc-dm" }]]);
  });

  it("every database call names the verified partner (the allowlist is per partner)", async () => {
    const db = fakeDb({ l10_partner_whoami: () => ({ data: { user_id: null, name: null, meetings: [] }, error: null }) });
    await handlePartnerOp({ ...base, op: "whoami" }, { rpc: db.rpc, partnerId: "ask-bubbles" });
    await handlePartnerOp({ ...base, op: "load", key: "stc-dm" }, { rpc: db.rpc, partnerId: "ask-bubbles" });
    expect(db.calls.map((c) => c[1].p_partner)).toEqual(["ask-bubbles", "ask-bubbles"]);
  });

  it("turns the database's refusal (other meeting, unknown person, no role) into a plain 404", async () => {
    const db = fakeDb({});
    for (const op of [
      { op: "load", key: "leadership" },
      { op: "save", key: "leadership", expectedVersion: 0, doc: {} },
      { op: "history-list", key: "leadership" },
      { op: "history-get", key: "leadership", version: 1 },
      { op: "recaps", key: "leadership" },
      { op: "end", key: "leadership", recap: { sessionId: "s", cascade: "", ratingAvg: null, durationSeconds: 0, attendees: [], openTodos: [], resolvedIssues: [] } },
    ]) {
      expect(await handlePartnerOp({ ...base, ...op }, deps(db.rpc))).toEqual({ status: 404, body: { error: "not_found" } });
    }
  });

  it("end passes the meeting notes only when there are some, so a recap without notes is the same call as before (20261205120000)", async () => {
    const db = fakeDb({ l10_partner_end_meeting: () => ({ data: { created: true }, error: null }) });
    const recap = { sessionId: "s", cascade: "", ratingAvg: null, durationSeconds: 0, attendees: [], openTodos: [], resolvedIssues: [] };
    await handlePartnerOp({ ...base, op: "end", key: "stc-dm", recap: { ...recap, notes: "Notes" } }, deps(db.rpc));
    await handlePartnerOp({ ...base, op: "end", key: "stc-dm", recap }, deps(db.rpc));
    expect(db.calls[0][1].p_notes).toBe("Notes");
    expect(db.calls[1][1]).not.toHaveProperty("p_notes");
    expect(db.calls[1][1]).not.toHaveProperty("p_todos_done");
    await handlePartnerOp({ ...base, op: "end", key: "stc-dm", recap: { ...recap, todosDone: 2, todosTotal: 5 } }, deps(db.rpc));
    expect(db.calls[2][1]).toMatchObject({ p_todos_done: 2, p_todos_total: 5 });
    expect((await handlePartnerOp({ ...base, op: "end", key: "stc-dm", recap: { ...recap, notes: "x".repeat(65_537) } }, deps(db.rpc))).status).toBe(400);
  });

  it("a stale save answers 409 with the latest version, so the page can merge", async () => {
    const db = fakeDb({
      l10_partner_save_meeting: () => ({ data: null, error: { code: "L1001" } }),
      l10_partner_load_meeting: () => ({ data: { version: 5, updated_at: "t", data: { todos: [] } }, error: null }),
    });
    const res = await handlePartnerOp({ ...base, op: "save", key: "stc-dm", expectedVersion: 4, doc: { todos: [] } }, deps(db.rpc));
    expect(res).toEqual({ status: 409, body: { ok: false, kind: "stale", latest: { version: 5, updatedAt: "t", doc: { todos: [] } } } });
  });

  it("the meeting bundle is a 404 unless the database lists the meeting for this person", async () => {
    const leaderOnly = fakeDb({ l10_partner_whoami: () => ({ data: { user_id: "u1", name: "Pat", meetings: [] }, error: null }) });
    expect((await handlePartnerOp({ ...base, op: "meeting", key: "stc-dm" }, deps(leaderOnly.rpc))).status).toBe(404);
    expect(leaderOnly.calls.map((c) => c[0])).toEqual(["l10_partner_whoami"]);

    const member = fakeDb({
      l10_partner_whoami: () => ({ data: { user_id: "u1", name: "Pat", meetings: [STC] }, error: null }),
      l10_partner_load_meeting: () => ({ data: null, error: null }),
      l10_partner_meeting_people: () => ({ data: [{ id: "u1", name: "Pat" }], error: null }),
    });
    const res = await handlePartnerOp({ ...base, op: "meeting", key: "stc-dm" }, deps(member.rpc));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ info: STC, viewer: { id: "u1", name: "Pat" }, loaded: { version: 0, updatedAt: null, doc: {} }, people: [{ id: "u1", name: "Pat" }] });
    expect((res.body.roster as { agenda: unknown[] }).agenda).toHaveLength(6); // the STC DM L10 has no Headlines since 13 Nov 2026
  });

  it("the roster comes from the Hub's own meeting config, with the meeting's leader and agenda", () => {
    const r = rosterFor("stc-dm")!;
    expect(r.members.length).toBeGreaterThan(0);
    expect(r.members.every((m) => m.first && m.name)).toBe(true);
    expect(r.leader).toBeTruthy();
    // Changed on purpose 13 Nov 2026 (the STC DM L10's leader asked): no Headlines, IDS 65, "AI Best Practice", and
    // its three DMs on the page; Madeline still leads it. Ask Sunny gets all of it from here.
    // Changed again on purpose 15 Nov 2026 (the owner's request): its Bloom Growth agenda, titles and minutes.
    expect(r.agenda.map((a) => `${a.key} ${a.minutes}`)).toEqual(["business-best 5", "scorecard 10", "rocks 8", "todos 5", "ids 25", "conclude 5"]);
    expect(r.agenda[0].title).toBe("AI Best Practice");
    expect(r.hints["business-best"]).toBe("Round-robin: each person shares one AI best practice, then you check them off.");
    // Changed on purpose 19 Nov 2026: the DMs host the STC SD L10s, which show each person's role (Madeline:
    // "SD and ASD roles"), so all three DMs carry "District Manager", as Shelley already did here.
    // Changed on purpose 7 Dec 2026 (Pau): NE Central's DM is no longer with the company.
    expect(r.members.map((m) => [m.name, m.role])).toEqual([["Sarah Cotton", "District Manager"], ["Shelley Harrison", "District Manager"]]);
    expect(r.leader).toBe("Madeline Patterson");
    // No Reference for the STC DM L10 (13 Nov 2026): the roster says so and carries no seats or plan at all.
    expect(r.reference).toBe(false);
    expect(Object.keys(r).sort()).toEqual(["agenda", "hints", "leader", "members", "reference"]);
    expect(rosterFor("leadership")!.reference).toBe(true);
    // Changed on purpose 15 Nov 2026 (the owner's request): the BCS DM L10 runs its Bloom Growth agenda (six sections,
    // AI Share first) instead of the full seven; Ask Bubbles gets it from here.
    expect(rosterFor("bcs-dm")!.agenda.map((a) => `${a.title} ${a.minutes}`)).toEqual(["AI Share 5", "Metrics 5", "Rocks 5", "To-dos 5", "Issues 45", "Wrap-up 5"]);
    expect(rosterFor("bcs-dm")!.hints["business-best"]).toBe("Round-robin: each person shares one AI use or tip, then you check them off.");
    expect(rosterFor("bcs-gm")!.hints["business-best"]).toBe("Round-robin: each person shares one business best, then you check them off.");
    expect(rosterFor("not-a-meeting")).toBeNull();
  });

  it("assistant config: the Hub's system prompt and models, only the meeting tools and notes, refused off the person's meetings", async () => {
    const db = fakeDb({ l10_partner_whoami: () => ({ data: { user_id: "u1", name: "Pat", meetings: [STC] }, error: null }) });
    const res = await handlePartnerOp({ ...base, op: "assistant-config", key: "stc-dm", pathname: "/meetings/stc-dm" }, deps(db.rpc));
    expect(res.status).toBe(200);
    expect(res.body.system).toContain("Leadership Hub Assistant");
    expect(res.body.system).toContain("inside Ask Sunny");
    expect(res.body.model).toBe("claude-sonnet-5-5");
    // draftNote joined on 13 Nov 2026 (the user asked for the Hub's note cards in Ask Sunny); every other Hub tool stays out.
    expect(Object.keys(res.body.tools as object)).toEqual(["getMeeting", "getMeetingRecaps", "draftNote"]);
    expect(res.body.system).toContain("draftNote works exactly as described above, but only for the people in STC DM L10");
    // "Open as document" (QA, 13 Nov 2026), then web search / fetch and attachments (the owner's decision, 13 Nov 2026)
    // work in Ask Sunny too: the prompt says so, and no longer calls them Hub-only.
    expect(res.body.system).toContain('"Open as document", web search and fetch, and attached images and PDFs work here as described above.');
    expect(res.body.system).not.toMatch(/web search[^.]*only in the Leadership Hub/);
    // The same assistant as the Hub's route, in every setting it uses: models, steps, output cap, Deep think, web tools, attachments.
    expect(res.body).toMatchObject({
      model: "claude-sonnet-5-5",
      deepModel: "claude-opus-5-5",
      maxSteps: 8,
      maxOutputTokens: 16_000,
      thinking: { type: "adaptive", display: "summarized" },
      effort: { fast: "medium", deep: "high" },
      webTools: { webSearch: { maxUses: 5 }, webFetch: { maxUses: 3, citations: { enabled: true } } },
      attachments: { maxFiles: 5, maxBytes: 10 * 1024 * 1024 },
    });
    expect((res.body.tools as { getMeeting: { inputSchema: { type: string } } }).getMeeting.inputSchema.type).toBe("object");
    expect((await handlePartnerOp({ ...base, op: "assistant-config", key: "leadership", pathname: "/" }, deps(db.rpc))).status).toBe(404);
  });

  it("assistant tools read through the partner path only, and cannot reach another meeting", async () => {
    const db = fakeDb({
      l10_partner_whoami: () => ({ data: { user_id: "u1", name: "Pat", meetings: [STC] }, error: null }),
      l10_partner_load_meeting: (a) => (a.p_meeting_key === "stc-dm" ? { data: { version: 1, updated_at: "t", data: { rocks: [{ id: "r1", title: "Open two salons", owner: "Pat", status: "on-track", milestones: [] }] } }, error: null } : { data: null, error: { code: "42501" } }),
    });
    const res = await handlePartnerOp({ ...base, op: "assistant-tool", key: "stc-dm", tool: "getMeeting", input: { meeting: "stc-dm", part: "rocks" } }, deps(db.rpc));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body.result)).toContain("Open two salons");
    // Asking the tool for the Leadership meeting finds nothing this person can open here.
    const other = await handlePartnerOp({ ...base, op: "assistant-tool", key: "stc-dm", tool: "getMeeting", input: { meeting: "leadership" } }, deps(db.rpc));
    expect(JSON.stringify(other.body.result)).not.toContain("Open two salons");
    expect(db.calls.filter((c) => c[0] === "l10_partner_load_meeting").every((c) => c[1].p_meeting_key === "stc-dm")).toBe(true);
    // Only the meeting tools and draftNote exist here.
    expect((await handlePartnerOp({ ...base, op: "assistant-tool", key: "stc-dm", tool: "getSalonDetails", input: {} }, deps(db.rpc))).status).toBe(400);
  });

  it("notifications: own notes only (the database filters), parsed like the Hub's bell", async () => {
    const note = { id: "00000000-0000-4000-8000-000000000001", kind: "mention", meeting_key: "stc-dm", meeting_name: "STC DM L10", item_id: "issues:i1", excerpt: "hi", actor_id: null, actor_name: "Lee", count: 1, created_at: "t", updated_at: "t", read_at: null };
    const db = fakeDb({
      l10_partner_notifications_list: () => ({ data: [note], error: null }),
      l10_partner_notifications_unread_count: () => ({ data: 1, error: null }),
      l10_partner_notifications_mark_read: () => ({ data: 1, error: null }),
    });
    expect((await handlePartnerOp({ ...base, op: "notifications-list" }, deps(db.rpc))).body).toEqual({ ok: true, notifications: [note] });
    expect((await handlePartnerOp({ ...base, op: "notifications-count" }, deps(db.rpc))).body).toEqual({ ok: true, count: 1 });
    expect((await handlePartnerOp({ ...base, op: "notifications-mark-read", ids: [note.id] }, deps(db.rpc))).status).toBe(200);
    expect((await handlePartnerOp({ ...base, op: "notifications-mark-read", ids: ["not-a-uuid"] }, deps(db.rpc))).status).toBe(400);
  });
});

describe("partner send-issue (Send to meeting on IDS)", () => {
  const SD = { ...STC, key: "stc-sd-one", name: "STC SD L10" };
  const SEND = { ...base, op: "send-issue", key: "stc-dm", issueId: "i1", to: "stc-sd-one" };
  const docs: Record<string, Record<string, unknown>> = {};
  const db = () =>
    fakeDb({
      l10_partner_whoami: () => ({ data: { user_id: "u1", name: "Pat Example", meetings: [STC, SD] }, error: null }),
      l10_partner_load_meeting: (a) => ({ data: { version: 1, updated_at: null, data: docs[a.p_meeting_key as string] ?? {} }, error: null }),
      l10_partner_save_meeting: (a) => {
        docs[a.p_meeting_key as string] = a.p_data as Record<string, unknown>;
        return { data: { version: 2, updated_at: "x" }, error: null };
      },
    });

  it("copies the issue onto the other allowlisted meeting through the partner save, Sent from this one", async () => {
    docs["stc-dm"] = { issues: [{ id: "i1", title: "Weekly topic", notes: "", resolved: false }] };
    docs["stc-sd-one"] = { issues: [] };
    const d = db();
    const res = await handlePartnerOp(SEND, deps(d.rpc));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, already: false, sentTo: { meetingKey: "stc-sd-one", meetingName: "STC SD L10", by: "Pat" } });
    expect((docs["stc-sd-one"].issues as { title: string; sentFrom: { meetingName: string } }[])[0]).toMatchObject({ title: "Weekly topic", sentFrom: { meetingName: "STC DM L10", issueId: "i1" } });
    expect(d.calls.filter(([fn]) => fn === "l10_partner_save_meeting").map(([, a]) => [a.p_partner, a.p_meeting_key])).toEqual([["ask-sunny", "stc-sd-one"]]);
  });

  it("a meeting the person may not open here (off the allowlist or not theirs) is a 404, and nothing is saved", async () => {
    const d = db();
    for (const to of ["leadership", "stc-sd-two"]) expect((await handlePartnerOp({ ...SEND, to }, deps(d.rpc))).status).toBe(404);
    expect(d.calls.some(([fn]) => fn === "l10_partner_save_meeting")).toBe(false);
  });

  it("the meeting op lists the person's other meetings here as targets", async () => {
    const d = db();
    const res = await handlePartnerOp({ ...base, op: "meeting", key: "stc-dm" }, deps(d.rpc));
    expect(res.body.sendTargets).toEqual([{ key: "stc-sd-one", name: "STC SD L10" }]);
  });
});

describe("partner notes", () => {
  const NOTE = { ...base, op: "send-note", key: "stc-dm", recipientIds: ["00000000-0000-4000-8000-000000000002"], text: "Please send the plan", ref: "tool_abc-1" };

  it("sends through the Hub's send_note as this person, for this meeting, and returns the Hub's per-person outcome", async () => {
    const db = fakeDb({ l10_partner_send_note: () => ({ data: [{ recipient: "00000000-0000-4000-8000-000000000002", name: "Noor Reader", status: "sent" }], error: null }) });
    const res = await handlePartnerOp(NOTE, deps(db.rpc));
    expect(res).toEqual({ status: 200, body: { ok: true, results: [{ id: "00000000-0000-4000-8000-000000000002", name: "Noor Reader", status: "sent" }] } });
    expect(db.calls).toEqual([["l10_partner_send_note", { p_partner: "ask-sunny", p_email: "pat@example.test", p_meeting_key: "stc-dm", p_recipients: NOTE.recipientIds, p_text: "Please send the plan", p_ref: "tool_abc-1" }]]);
  });

  it("maps the database's answers like the Hub's own send: no access is a 404, the hourly limit and bad input are reasons", async () => {
    expect((await handlePartnerOp(NOTE, deps(fakeDb({}).rpc))).status).toBe(404);
    expect((await handlePartnerOp(NOTE, deps(fakeDb({ l10_partner_send_note: () => ({ data: null, error: { code: "54000" } }) }).rpc))).body).toEqual({ ok: false, reason: "limit" });
    expect((await handlePartnerOp(NOTE, deps(fakeDb({ l10_partner_send_note: () => ({ data: null, error: { code: "22023" } }) }).rpc))).body).toEqual({ ok: false, reason: "invalid" });
  });

  it("refuses a malformed note before the database: no recipients, more than 10, over 500 characters, a bad reference", async () => {
    const db = fakeDb({});
    for (const bad of [{ recipientIds: [] }, { recipientIds: Array(11).fill(NOTE.recipientIds[0]) }, { recipientIds: ["not-a-uuid"] }, { text: "x".repeat(501) }, { text: "   " }, { ref: "bad ref!" }]) {
      expect((await handlePartnerOp({ ...NOTE, ...bad }, deps(db.rpc))).status).toBe(400);
    }
    expect(db.calls).toEqual([]);
  });

  it("the Hub's own draftNote tool drafts the card from this meeting's people (read through the partner path)", async () => {
    const db = fakeDb({
      l10_partner_whoami: () => ({ data: { user_id: "u1", name: "Pat", meetings: [STC] }, error: null }),
      l10_partner_meeting_people: (a) => (a.p_meeting_key === "stc-dm" ? { data: [{ id: "00000000-0000-4000-8000-000000000002", name: "Noor Reader" }], error: null } : { data: null, error: { code: "42501" } }),
    });
    const res = await handlePartnerOp({ ...base, op: "assistant-tool", key: "stc-dm", tool: "draftNote", input: { to: ["Noor"], message: "Please send the plan" } }, deps(db.rpc));
    expect(res.status).toBe(200);
    expect(res.body.result).toMatchObject({ status: "draft_not_sent", meeting: { key: "stc-dm" }, to: [{ id: "00000000-0000-4000-8000-000000000002", name: "Noor Reader" }], message: "Please send the plan" });
  });
});

describe("partner admin actions (the Hub's hub_admin rule)", () => {
  const RID = "00000000-0000-4000-8000-0000000000aa";
  it("delete / restore a recap go to the partner functions for this person and map the Hub's answers", async () => {
    const ok = fakeDb({ l10_partner_delete_recap: () => ({ data: { deleted: true }, error: null }), l10_partner_restore_recap: () => ({ data: { restored: true, already: true }, error: null }) });
    expect((await handlePartnerOp({ ...base, op: "delete-recap", id: RID }, deps(ok.rpc))).body).toEqual({ ok: true, already: false });
    expect((await handlePartnerOp({ ...base, op: "restore-recap", id: RID }, deps(ok.rpc))).body).toEqual({ ok: true, already: true });
    expect(ok.calls).toEqual([["l10_partner_delete_recap", { p_partner: "ask-sunny", p_email: "pat@example.test", p_id: RID }], ["l10_partner_restore_recap", { p_partner: "ask-sunny", p_email: "pat@example.test", p_id: RID }]]);
    const refused = fakeDb({});
    expect((await handlePartnerOp({ ...base, op: "delete-recap", id: RID }, deps(refused.rpc))).body).toEqual({ ok: false, kind: "forbidden", message: "Only hub admins can delete recaps." });
    expect((await handlePartnerOp({ ...base, op: "delete-recap", id: "nope" }, deps(refused.rpc))).status).toBe(400);
  });

  it("restore-version: not an admin gets the Hub's words and nothing is read or saved", async () => {
    const db = fakeDb({ l10_partner_whoami: () => ({ data: { user_id: "u1", name: "Pat", is_hub_admin: false, meetings: [STC] }, error: null }) });
    expect((await handlePartnerOp({ ...base, op: "restore-version", key: "stc-dm", version: 2 }, deps(db.rpc))).body).toEqual({ ok: false, message: "Only a Leadership Hub admin can restore a version." });
    expect(db.calls.map((c) => c[0])).toEqual(["l10_partner_whoami"]);
  });

  it("the meeting bundle says whether the viewer is a hub admin (display only)", async () => {
    const db = fakeDb({
      l10_partner_whoami: () => ({ data: { user_id: "u1", name: "Pat", is_hub_admin: true, meetings: [STC] }, error: null }),
      l10_partner_load_meeting: () => ({ data: null, error: null }),
      l10_partner_meeting_people: () => ({ data: [], error: null }),
    });
    expect((await handlePartnerOp({ ...base, op: "meeting", key: "stc-dm" }, deps(db.rpc))).body.viewer).toEqual({ id: "u1", name: "Pat", isHubAdmin: true });
  });
});

describe("partner issue files (a reviewed widening of the service key: l10-files, this meeting's folder, short links)", () => {
  /** A fake Storage bucket that records every call. Only the two signing calls exist: nothing can list or delete. */
  function fakeStorage() {
    const calls: string[] = [];
    const files = (meetingKey: string, uploadedBy: string | null): FilesClient => {
      calls.push(`client:${meetingKey}:${uploadedBy}`);
      return {
        auth: { getUser: async () => ({ data: { user: { user_metadata: { full_name: uploadedBy ?? "" }, email: null } } }) },
        storage: {
          from: (bucket: string) => ({
            createSignedUploadUrl: async (path: string) => (calls.push(`upload:${bucket}:${path}`), { data: { signedUrl: "https://storage.test/up", token: "t", path }, error: null }),
            createSignedUrl: async (path: string, ttl: number) => (calls.push(`read:${bucket}:${path}:${ttl}`), { data: { signedUrl: "https://storage.test/read" }, error: null }),
          }),
        },
      };
    };
    return { calls, files };
  }
  const member = () => fakeDb({ l10_partner_whoami: () => ({ data: { user_id: "u1", name: "Pat Example", meetings: [STC] }, error: null }) });
  const pdfHead = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0, 0, 0, 0, 0]);
  const fetcher = (bytes: Uint8Array, total: number) => async () => ({ ok: true, status: 206, headers: { get: (h: string) => (h === "content-range" ? `bytes 0-15/${total}` : null) }, arrayBuffer: async () => bytes.slice().buffer });

  it("prepares an upload for a member: the database is asked first, then one signed upload address under stc-dm/", async () => {
    const db = member();
    const st = fakeStorage();
    const res = await handlePartnerOp({ ...base, op: "file-prepare", key: "stc-dm", issueId: "i1", name: "Plan.pdf", size: 1000 }, { ...deps(db.rpc), files: st.files });
    expect(res.body).toMatchObject({ ok: true, data: { mode: "storage", contentType: "application/pdf" } });
    expect(db.calls.map(([fn, a]) => [fn, a.p_partner])).toEqual([["l10_partner_whoami", "ask-sunny"]]);
    expect(st.calls[0]).toBe("client:stc-dm:Pat Example");
    expect(st.calls[1]).toMatch(/^upload:l10-files:stc-dm\/i1\//);
  });

  it("a non-member, a person of another partner, or another meeting is refused (404) and Storage is never reached", async () => {
    for (const [who, key] of [
      [fakeDb({ l10_partner_whoami: () => ({ data: { user_id: "u2", name: "Lee", meetings: [] }, error: null }) }), "stc-dm"], // not a member
      [fakeDb({ l10_partner_whoami: () => ({ data: { user_id: null, name: null, meetings: [] }, error: null }) }), "stc-dm"], // unknown / other partner's allowlist
      [member(), "leadership"], // a meeting not on the allowlist
    ] as const) {
      const st = fakeStorage();
      for (const op of [
        { op: "file-prepare", key, issueId: "i1", name: "Plan.pdf", size: 1000 },
        { op: "file-finish", key, issueId: "i1", path: `${key}/i1/abc-Plan.pdf`, name: "Plan.pdf" },
        { op: "file-open", key, path: `${key}/i1/abc-Plan.pdf` },
      ]) {
        expect((await handlePartnerOp({ ...base, ...op }, { ...deps(who.rpc), partnerId: "ask-sunny", files: st.files })).status).toBe(404);
      }
      expect(st.calls).toEqual([]);
    }
  });

  it("a path outside stc-dm is refused before any Storage call", async () => {
    const st = fakeStorage();
    for (const op of [
      { op: "file-finish", key: "stc-dm", issueId: "i1", path: "leadership/i1/abc-Plan.pdf", name: "Plan.pdf" },
      { op: "file-finish", key: "stc-dm", issueId: "i1", path: "stc-dm/../leadership/i1/abc-Plan.pdf", name: "Plan.pdf" },
      { op: "file-open", key: "stc-dm", path: "leadership/i1/abc-Plan.pdf" },
      { op: "file-open", key: "stc-dm", path: "/etc/passwd" },
    ]) {
      const res = await handlePartnerOp({ ...base, ...op }, { ...deps(member().rpc), files: st.files });
      expect(res.body).toMatchObject({ ok: false, error: { kind: "validation" } });
    }
    expect(st.calls.filter((c) => !c.startsWith("client:"))).toEqual([]);
  });

  it("the Hub's size and type rules: over 25 MB or a type it does not take never gets an upload address", async () => {
    const st = fakeStorage();
    const big = await handlePartnerOp({ ...base, op: "file-prepare", key: "stc-dm", issueId: "i1", name: "Plan.pdf", size: 26_214_401 }, { ...deps(member().rpc), files: st.files });
    expect(big.body).toMatchObject({ ok: false, error: { kind: "validation" } });
    const exe = await handlePartnerOp({ ...base, op: "file-prepare", key: "stc-dm", issueId: "i1", name: "run.exe", size: 10 }, { ...deps(member().rpc), files: st.files });
    expect(exe.body).toMatchObject({ ok: false, error: { kind: "validation", message: "Only PDF, Word (docx), Excel (xlsx), PowerPoint (pptx), PNG and JPG files can be added." } });
    expect(st.calls.filter((c) => c.startsWith("upload:"))).toEqual([]);
  });

  it("finish checks the stored file's real size and first bytes, as the Hub does", async () => {
    const path = "stc-dm/i1/abcdefgh-Plan.pdf";
    const ok = await handlePartnerOp({ ...base, op: "file-finish", key: "stc-dm", issueId: "i1", path, name: "Plan.pdf" }, { ...deps(member().rpc), files: fakeStorage().files, fetcher: fetcher(pdfHead, 2000) });
    expect(ok.body).toMatchObject({ ok: true, data: { path, size: 2000, bucket: "l10-files", uploadedBy: "Pat" } });
    const fake = await handlePartnerOp({ ...base, op: "file-finish", key: "stc-dm", issueId: "i1", path, name: "Plan.pdf" }, { ...deps(member().rpc), files: fakeStorage().files, fetcher: fetcher(new Uint8Array(16), 2000) });
    expect(fake.body).toMatchObject({ ok: false, error: { message: "The file does not look like a real PDF file, so it was not attached." } });
    const huge = await handlePartnerOp({ ...base, op: "file-finish", key: "stc-dm", issueId: "i1", path, name: "Plan.pdf" }, { ...deps(member().rpc), files: fakeStorage().files, fetcher: fetcher(pdfHead, 26_214_401) });
    expect(huge.body).toMatchObject({ ok: false, error: { message: "The file is larger than 25 MB." } });
  });
});

describe("the partner Storage client (service.server.ts)", () => {
  afterEach(() => {
    vi.doUnmock("@supabase/supabase-js");
    vi.resetModules();
  });

  async function load() {
    const storageCalls: string[] = [];
    vi.resetModules();
    vi.doMock("server-only", () => ({}));
    vi.doMock("@supabase/supabase-js", () => ({
      createClient: () => ({
        rpc: async () => ({ data: null, error: null }),
        storage: {
          from: (bucket: string) =>
            new Proxy(
              {},
              {
                get: (_t, method: string) => async (path: string, ttl?: number) => (storageCalls.push(`${method}:${bucket}:${path}${ttl ? `:${ttl}` : ""}`), { data: { signedUrl: "u", token: "t", path }, error: null }),
              },
            ),
        },
      }),
    }));
    const mod = await import("./service.server");
    return { storageCalls, client: mod.partnerFilesClient({ url: "https://hub.test", serviceKey: "k" }, "stc-dm", "Pat Example") };
  }

  it("signs only inside stc-dm/ in l10-files, read links at most 60 seconds, and offers nothing else", async () => {
    const { storageCalls, client } = await load();
    await client.storage!.from("l10-files").createSignedUrl("stc-dm/i1/abc-Plan.pdf", 3600);
    await client.storage!.from("l10-files").createSignedUploadUrl("stc-dm/i1/abc-Plan.pdf");
    expect(storageCalls).toEqual(["createSignedUrl:l10-files:stc-dm/i1/abc-Plan.pdf:60", "createSignedUploadUrl:l10-files:stc-dm/i1/abc-Plan.pdf"]);
    expect(Object.keys(client.storage!.from("l10-files")).sort()).toEqual(["createSignedUploadUrl", "createSignedUrl"]);
  });

  it("refuses another meeting's folder, a climbing path or another bucket without calling Storage", async () => {
    const { storageCalls, client } = await load();
    for (const [bucket, path] of [
      ["l10-files", "leadership/i1/abc-Plan.pdf"],
      ["l10-files", "stc-dm/../leadership/i1/abc-Plan.pdf"],
      ["l10-files", "stc-dmx/i1/abc-Plan.pdf"],
      ["avatars", "stc-dm/i1/abc-Plan.pdf"],
    ]) {
      expect((await client.storage!.from(bucket).createSignedUrl(path, 60)).error).toEqual({ message: "forbidden" });
      expect((await client.storage!.from(bucket).createSignedUploadUrl(path)).error).toEqual({ message: "forbidden" });
    }
    expect(storageCalls).toEqual([]);
  });
});

describe("partner route", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://hub.example.test");
    vi.stubEnv("LEADERSHIP_HUB_SUPABASE_SECRET_KEY", "service-key");
    vi.stubEnv("HUB_PARTNER_SECRET_ASK_SUNNY", SECRET);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  const request = (body: string, headers: Record<string, string>) => new Request("https://hub.example.test/api/partner/l10", { method: "POST", body, headers });
  const signed = (payload: object, secret = SECRET, partner = "ask-sunny") => {
    const body = JSON.stringify(payload);
    const ts = String(Date.now());
    return request(body, { [PARTNER_HEADERS.partner]: partner, [PARTNER_HEADERS.timestamp]: ts, [PARTNER_HEADERS.signature]: signPartnerRequest(secret, partner, ts, body) });
  };

  it.each(["HUB_PARTNER_SECRET_ASK_SUNNY", "LEADERSHIP_HUB_SUPABASE_SECRET_KEY", "LEADERSHIP_HUB_SUPABASE_URL"])("answers 404 to everything when %s is unset", async (name) => {
    vi.stubEnv(name, "");
    const { POST } = await import("@/app/api/partner/l10/route");
    expect((await POST(signed({ ...base, op: "whoami" }))).status).toBe(404);
  });

  it("answers 404 to an unsigned or wrongly signed request, without calling the database", async () => {
    const { POST } = await import("@/app/api/partner/l10/route");
    expect((await POST(request(JSON.stringify({ ...base, op: "whoami" }), {}))).status).toBe(404);
    expect((await POST(signed({ ...base, op: "whoami" }, "z".repeat(40)))).status).toBe(404);
  });

  /** A fake database behind the route: nonces are claimed once, like l10.partner_nonces. */
  const mockDb = (claims: Set<string>, calls: string[] = []) =>
    vi.doMock("@/lib/partner/service.server", async (orig) => ({
      ...(await orig<typeof import("./service.server")>()),
      partnerRpc: () => async (fn: string, args: Record<string, unknown>) => {
        calls.push(`${fn}:${String(args.p_partner)}`);
        if (fn === "l10_partner_claim_nonce") {
          const first = !claims.has(String(args.p_nonce));
          claims.add(String(args.p_nonce));
          return { data: first, error: null };
        }
        return { data: { user_id: null, name: null, meetings: [] }, error: null };
      },
    }));

  it("refuses a replayed request (same nonce) even with a valid signature: the claim is in the database, shared by every instance", async () => {
    const claims = new Set<string>();
    mockDb(claims);
    const payload = { ...base, nonce: "replay-nonce-0000001", op: "whoami" };
    expect((await (await import("@/app/api/partner/l10/route")).POST(signed(payload))).status).toBe(200);
    // A different server instance (fresh module, no memory of the first request) still refuses it.
    vi.resetModules();
    mockDb(claims);
    expect((await (await import("@/app/api/partner/l10/route")).POST(signed(payload))).status).toBe(404);
    vi.doUnmock("@/lib/partner/service.server");
  });

  it("each partner signs with its own secret: Sunny's secret cannot sign as another partner, and an unconfigured partner is a 404", async () => {
    const calls: string[] = [];
    mockDb(new Set(), calls);
    const { POST } = await import("@/app/api/partner/l10/route");
    // Signed with Ask Sunny's secret but claiming to be ask-bubbles (no secret configured for it): refused.
    expect((await POST(signed({ ...base, nonce: "partner-nonce-000001", op: "whoami" }, SECRET, "ask-bubbles"))).status).toBe(404);
    vi.stubEnv("HUB_PARTNER_SECRET_ASK_BUBBLES", "b".repeat(40));
    // ask-bubbles configured with its own secret: Ask Sunny's secret still cannot sign as it.
    expect((await POST(signed({ ...base, nonce: "partner-nonce-000002", op: "whoami" }, SECRET, "ask-bubbles"))).status).toBe(404);
    expect(calls).toEqual([]);
    // With its own secret it gets through, and the database is told it is ask-bubbles (its own allowlist applies).
    expect((await POST(signed({ ...base, nonce: "partner-nonce-000003", op: "whoami" }, "b".repeat(40), "ask-bubbles"))).status).toBe(200);
    expect(calls).toEqual(["l10_partner_claim_nonce:ask-bubbles", "l10_partner_whoami:ask-bubbles"]);
    vi.doUnmock("@/lib/partner/service.server");
  });
});

describe("the service key stays in one place", () => {
  it("only the partner route imports the service-role module", () => {
    const root = join(process.cwd(), "src");
    const importers: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && /from "(@\/lib\/partner\/|\.\/)service\.server"/.test(readFileSync(full, "utf8"))) importers.push(relative(root, full).replace(/\\/g, "/"));
      }
    };
    walk(root);
    expect(importers.sort()).toEqual(["app/api/partner/l10/route.ts", "lib/partner/ops.ts"]);
    // ops.ts imports the type only.
    expect(readFileSync(join(root, "lib/partner/ops.ts"), "utf8")).toMatch(/import type \{ PartnerRpc \} from "\.\/service\.server"/);
  });

  it("the secret key is read nowhere else in the app", () => {
    const root = join(process.cwd(), "src");
    const readers: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && /SUPABASE_SECRET_KEY|SERVICE_ROLE/.test(readFileSync(full, "utf8"))) readers.push(relative(root, full).replace(/\\/g, "/"));
      }
    };
    walk(root);
    // 30 Nov 2026: AI Training's sync receiver is the second, reviewed reader; it calls one database function only
    // (src/lib/ai-training/sync-receive.test.ts pins that).
    // 15 Dec 2026: the nightly BCS upload's store is the third, reviewed reader; it calls public.bcs_figures_import_machine
    // only (src/app/api/reporting/bcs-intake/route.test.ts pins that).
    // 28 Dec 2026: the People page's logins are the fourth, reviewed reader; it calls Supabase Auth's admin API only
    // (src/lib/people/people.test.ts pins that).
    expect(readers.sort()).toEqual(["lib/ai-training/sync-store.server.ts", "lib/bcs/intake-store.server.ts", "lib/partner/service.server.ts", "lib/people/auth-admin.server.ts"]);
  });

  it("the key reaches Storage only to sign one meeting's l10-files paths: it never lists, deletes, uploads or downloads", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/partner/service.server.ts"), "utf8");
    // One Storage use, for the one bucket, wrapped by partnerFilesClient.
    expect(src.match(/\.storage\b/g)).toHaveLength(1);
    expect(src).toMatch(/serviceClient\(config\)\.storage\.from\(L10_BUCKET\)/);
    for (const call of ["list", "remove", "upload", "download", "move", "copy", "update", "createBucket", "deleteBucket", "emptyBucket", "createSignedUrls", "getPublicUrl"]) {
      expect(src).not.toMatch(new RegExp(`bucket\\.${call}\\(`));
    }
    // And nothing else in the app reaches Storage through the partner module.
    expect(readFileSync(join(process.cwd(), "src/app/api/partner/l10/route.ts"), "utf8")).not.toMatch(/\.storage\b/);
  });
});

describe("the partner assistant config is the Hub route's own settings", () => {
  it("the Hub's route reads the same constants it serves to partners (one source)", () => {
    const route = readFileSync(join(process.cwd(), "src/app/api/assistant/route.ts"), "utf8");
    expect(route).toContain("webSearch_20260318(WEB_TOOLS.webSearch)");
    expect(route).toContain("webFetch_20260318(WEB_TOOLS.webFetch)");
    expect(route).toContain("maxOutputTokens: MAX_OUTPUT_TOKENS");
    expect(route).toContain("thinking: THINKING");
    expect(route).toContain("effort: effortFor(deep)");
    expect(route).toContain("isStepCount(MAX_STEPS)");
  });
});

describe("partner calendar op (docs/calendar-design.md §3a)", () => {
  const ROW = { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", cadence: "Tuesdays · 90 min", date: "2026-12-01", start_time: "10:00", minutes: 90, tz: "America/Chicago" };
  it("returns the person's allowlisted occurrences as events, through l10_partner_calendar with the verified partner id", async () => {
    const db = fakeDb({ l10_partner_calendar: () => ({ data: [ROW], error: null }) });
    const r = await handlePartnerOp({ op: "calendar", from: "2026-11-30", to: "2026-12-06", ...base }, deps(db.rpc));
    expect(r.status).toBe(200);
    expect(r.body.events).toEqual([{ id: "hub:meeting:stc-dm:2026-12-01", source: "leadership-hub", kind: "meeting", title: "STC DM L10", date: "2026-12-01", startTime: "10:00", minutes: 90, status: "upcoming", href: "/meetings/stc-dm", meetingKey: "stc-dm" }]);
    expect(db.calls).toEqual([
      ["l10_partner_calendar", { p_partner: "ask-sunny", p_email: "pat@example.test", p_from: "2026-11-30", p_to: "2026-12-06" }],
      ["calendar_partner_reminders", { p_partner: "ask-sunny", p_email: "pat@example.test", p_from: "2026-11-30", p_to: "2026-12-06" }],
    ]);
    // Reminders unreadable: meetings still come back, marked partial.
    expect(r.body.partial).toBe(true);
  });
  it("adds the person's Hub reminders (own and team), never with a delete handle", async () => {
    const db = fakeDb({
      l10_partner_calendar: () => ({ data: [], error: null }),
      calendar_partner_reminders: () => ({ data: [{ id: "11111111-1111-1111-1111-111111111111", title: "Order lamps", date: "2026-12-02", start_time: null, visibility: "only_me", mine: true, owner_name: null }], error: null }),
    });
    const r = await handlePartnerOp({ op: "calendar", from: "2026-11-30", to: "2026-12-06", ...base }, deps(db.rpc));
    const [e] = r.body.events as Record<string, unknown>[];
    expect(e).toMatchObject({ id: "hub:reminder:11111111-1111-1111-1111-111111111111", kind: "reminder", title: "Order lamps", mine: true, visibility: "only_me" });
    expect(e.reminderId).toBeUndefined();
    expect(r.body.partial).toBeUndefined();
  });
  it("refuses a bad range before the database, and a database refusal is a plain 404", async () => {
    const db = fakeDb({});
    expect((await handlePartnerOp({ op: "calendar", from: "2026-12-06", to: "2026-11-30", ...base }, deps(db.rpc))).status).toBe(400);
    expect((await handlePartnerOp({ op: "calendar", from: "2026-01-01", to: "2026-06-01", ...base }, deps(db.rpc))).status).toBe(400);
    expect((await handlePartnerOp({ op: "calendar", from: "soon", to: "2026-06-01", ...base }, deps(db.rpc))).status).toBe(400);
    expect(db.calls).toEqual([]);
    expect((await handlePartnerOp({ op: "calendar", from: "2026-11-30", to: "2026-12-06", ...base }, deps(db.rpc))).status).toBe(404);
  });
  it("never returns meeting content, only what the occurrence rows hold", async () => {
    const db = fakeDb({ l10_partner_calendar: () => ({ data: [{ ...ROW, data: { scorecard: [] }, description: "secret" }], error: null }) });
    const r = await handlePartnerOp({ op: "calendar", from: "2026-11-30", to: "2026-12-06", ...base }, deps(db.rpc));
    expect(JSON.stringify(r.body)).not.toMatch(/scorecard|secret/);
  });
});

describe("partner meeting-schedules op (docs/calendar-design.md §5d)", () => {
  const ROW = { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", cadence: "Mondays · 90 min", weekday: 1, start_time: null, minutes: 90, tz: "America/Chicago" };
  it("returns the person's allowlisted meetings with day, time, length and the page's attendees", async () => {
    const db = fakeDb({ l10_partner_meeting_schedules: () => ({ data: [ROW], error: null }) });
    const r = await handlePartnerOp({ op: "meeting-schedules", ...base }, deps(db.rpc));
    expect(r.status).toBe(200);
    const [m] = r.body.meetings as Record<string, unknown>[];
    expect(m).toMatchObject({ key: "stc-dm", weekday: 1, startTime: null, minutes: 90, href: "/meetings/stc-dm" });
    expect(Array.isArray(m.attendees) && (m.attendees as string[]).length).toBeGreaterThan(0);
    // The second read (17 Dec 2026): who has been taken off a meeting, as the same person.
    const who = { p_partner: "ask-sunny", p_email: "pat@example.test" };
    // 28 Dec 2026: and who was added from the People page.
    expect(db.calls).toEqual([["l10_partner_meeting_schedules", who], ["l10_partner_attendee_removals", who], ["l10_partner_attendee_additions", who]]);
  });
  it("someone taken off a meeting is not among its attendees", async () => {
    const db = fakeDb({ l10_partner_meeting_schedules: () => ({ data: [ROW], error: null }), l10_partner_attendee_removals: () => ({ data: [{ meeting_key: "stc-dm", name: "Shelley Harrison" }], error: null }) });
    const r = await handlePartnerOp({ op: "meeting-schedules", ...base }, deps(db.rpc));
    expect(JSON.stringify(r.body)).not.toContain("Shelley Harrison");
  });
  it("a database refusal is a plain 404, and nothing beyond the schedule rows is returned", async () => {
    expect((await handlePartnerOp({ op: "meeting-schedules", ...base }, deps(fakeDb({}).rpc))).status).toBe(404);
    const db = fakeDb({ l10_partner_meeting_schedules: () => ({ data: [{ ...ROW, data: { scorecard: [] }, description: "secret" }], error: null }) });
    const r = await handlePartnerOp({ op: "meeting-schedules", ...base }, deps(db.rpc));
    expect(JSON.stringify(r.body)).not.toMatch(/scorecard|secret/);
  });
});

describe("calendar-only meetings and set-meeting-schedule (the owner, 27 Nov 2026: \"plot the calendar pls for all meetings recurring DM L10 etc\")", () => {
  it("a meeting the app may show but not open is marked opensInApp false, on the calendar and in the details", async () => {
    const db = fakeDb({
      l10_partner_calendar: () => ({
        data: [
          { key: "leadership", name: "Leadership L10", date: "2026-11-30", start_time: "09:00", minutes: 90, opens_in_app: false },
          { key: "stc-dm", name: "STC DM L10", date: "2026-11-30", start_time: null, minutes: 90, opens_in_app: true },
        ],
        error: null,
      }),
      calendar_partner_reminders: () => ({ data: [], error: null }),
      l10_partner_meeting_schedules: () => ({ data: [{ key: "maintenance", name: "Maintenance L10", weekday: 3, start_time: null, minutes: 60, opens_in_app: false }], error: null }),
    });
    const cal = await handlePartnerOp({ op: "calendar", from: "2026-11-29", to: "2026-12-05", ...base }, deps(db.rpc));
    const events = cal.body.events as Record<string, unknown>[];
    expect(events.find((e) => e.meetingKey === "leadership")).toMatchObject({ opensInApp: false, startTime: "09:00" });
    expect(events.find((e) => e.meetingKey === "stc-dm")).not.toHaveProperty("opensInApp");
    const details = await handlePartnerOp({ op: "meeting-schedules", ...base }, deps(db.rpc));
    expect((details.body.meetings as Record<string, unknown>[])[0]).toMatchObject({ key: "maintenance", weekday: 3, opensInApp: false });
  });

  it("set-meeting-schedule passes the day, Central time and length to the database, and says why a save was refused", async () => {
    const db = fakeDb({ l10_partner_set_meeting_schedule: () => ({ data: { key: "stc-sd-one" }, error: null }) });
    const ok = await handlePartnerOp({ op: "set-meeting-schedule", key: "stc-sd-one", weekday: 2, time: "10:30", minutes: 60, ...base }, deps(db.rpc));
    expect(ok).toEqual({ status: 200, body: { ok: true } });
    expect(db.calls).toEqual([
      ["l10_partner_set_meeting_schedule", { p_partner: "ask-sunny", p_email: "pat@example.test", p_meeting_key: "stc-sd-one", p_weekday: 2, p_time: "10:30", p_minutes: 60 }],
    ]);
    const refused = fakeDb({ l10_partner_set_meeting_schedule: () => ({ data: null, error: { code: "42501" } }) });
    expect((await handlePartnerOp({ op: "set-meeting-schedule", key: "stc-dm", weekday: 1, time: null, minutes: 90, ...base }, deps(refused.rpc))).body).toEqual({ ok: false, reason: "forbidden" });
    const bad = fakeDb({ l10_partner_set_meeting_schedule: () => ({ data: null, error: { code: "22023" } }) });
    expect((await handlePartnerOp({ op: "set-meeting-schedule", key: "stc-dm", weekday: 1, time: null, minutes: 90, ...base }, deps(bad.rpc))).body).toEqual({ ok: false, reason: "invalid" });
  });

  // A district manager, 1 Dec 2026: "change the time and date of my meetings to Bi-weekly" (20261226120000).
  it("set-meeting-schedule passes every 2 weeks and its first date; left out, nothing new is sent (the database keeps it)", async () => {
    const db = fakeDb({ l10_partner_set_meeting_schedule: () => ({ data: { key: "stc-sd-one" }, error: null }) });
    await handlePartnerOp({ op: "set-meeting-schedule", key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-08", ...base }, deps(db.rpc));
    await handlePartnerOp({ op: "set-meeting-schedule", key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, ...base }, deps(db.rpc));
    expect(db.calls).toEqual([
      ["l10_partner_set_meeting_schedule", { p_partner: "ask-sunny", p_email: "pat@example.test", p_meeting_key: "stc-sd-one", p_weekday: 2, p_time: "10:00", p_minutes: 60, p_every_weeks: 2, p_first_date: "2026-12-08" }],
      ["l10_partner_set_meeting_schedule", { p_partner: "ask-sunny", p_email: "pat@example.test", p_meeting_key: "stc-sd-one", p_weekday: 2, p_time: "10:00", p_minutes: 60 }],
    ]);
  });

  it("meeting-schedules sends every_weeks and first_date on to the Ask apps (so they offer every 2 weeks)", async () => {
    const db = fakeDb({
      l10_partner_meeting_schedules: () => ({
        data: [{ key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: 2, start_time: "10:00", minutes: 60, every_weeks: 2, first_date: "2026-12-08" }],
        error: null,
      }),
    });
    const details = await handlePartnerOp({ op: "meeting-schedules", ...base }, deps(db.rpc));
    expect((details.body.meetings as Record<string, unknown>[])[0]).toMatchObject({ key: "stc-sd-one", weekday: 2, everyWeeks: 2, firstDate: "2026-12-08" });
  });
});

describe("set-meeting-occurrence (the owner, 27 Nov 2026: \"make it recurring or just for that specific time\")", () => {
  it("passes one date's Central time, length or cancellation to the database, and says why a save was refused", async () => {
    const db = fakeDb({ l10_partner_set_meeting_occurrence: () => ({ data: { key: "stc-dm" }, error: null }) });
    const ok = await handlePartnerOp({ op: "set-meeting-occurrence", key: "stc-dm", date: "2026-11-02", time: "11:30", minutes: null, cancelled: false, ...base }, deps(db.rpc));
    expect(ok).toEqual({ status: 200, body: { ok: true } });
    expect(db.calls).toEqual([
      ["l10_partner_set_meeting_occurrence", { p_partner: "ask-sunny", p_email: "pat@example.test", p_meeting_key: "stc-dm", p_date: "2026-11-02", p_time: "11:30", p_minutes: null, p_cancelled: false }],
    ]);
    const refused = fakeDb({ l10_partner_set_meeting_occurrence: () => ({ data: null, error: { code: "42501" } }) });
    expect((await handlePartnerOp({ op: "set-meeting-occurrence", key: "stc-dm", date: "2026-11-02", time: null, minutes: null, cancelled: true, ...base }, deps(refused.rpc))).body).toEqual({ ok: false, reason: "forbidden" });
    const wrongDay = fakeDb({ l10_partner_set_meeting_occurrence: () => ({ data: null, error: { code: "22023" } }) });
    expect((await handlePartnerOp({ op: "set-meeting-occurrence", key: "stc-dm", date: "2026-11-03", time: "09:00", minutes: null, cancelled: false, ...base }, deps(wrongDay.rpc))).body).toEqual({ ok: false, reason: "invalid" });
  });
  it("a one-off date reaches the partner calendar marked oneOff", async () => {
    const db = fakeDb({
      l10_partner_calendar: () => ({ data: [{ key: "stc-dm", name: "STC DM L10", date: "2026-11-02", start_time: "11:30", minutes: 90, opens_in_app: true, one_off: true }], error: null }),
      calendar_partner_reminders: () => ({ data: [], error: null }),
    });
    const r = await handlePartnerOp({ op: "calendar", from: "2026-11-01", to: "2026-11-07", ...base }, deps(db.rpc));
    expect((r.body.events as Record<string, unknown>[])[0]).toMatchObject({ meetingKey: "stc-dm", startTime: "11:30", oneOff: true });
  });
});

describe("calendar rows for a meeting the person does not attend (20261218120000)", () => {
  it("are marked attending false and carry no team", async () => {
    const db = fakeDb({
      l10_partner_calendar: () => ({ data: [{ key: "leadership", name: "Leadership L10", date: "2026-11-30", start_time: "09:00", minutes: 90, attending: false, opens_in_app: false }], error: null }),
      calendar_partner_reminders: () => ({ data: [], error: null }),
    });
    const r = await handlePartnerOp({ op: "calendar", from: "2026-11-29", to: "2026-12-05", ...base }, deps(db.rpc));
    expect((r.body.events as Record<string, unknown>[])[0]).toMatchObject({ meetingKey: "leadership", attending: false, startTime: "09:00" });
  });
});
