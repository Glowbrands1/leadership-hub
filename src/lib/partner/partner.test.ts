// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handlePartnerOp, rosterFor } from "./ops";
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
    expect((res.body.roster as { agenda: unknown[] }).agenda).toHaveLength(7);
  });

  it("the roster comes from the Hub's own meeting config, with the meeting's leader and agenda", () => {
    const r = rosterFor("stc-dm")!;
    expect(r.members.length).toBeGreaterThan(0);
    expect(r.members.every((m) => m.first && m.name)).toBe(true);
    expect(r.leader).toBeTruthy();
    expect(r.agenda.map((a) => a.key)).toEqual(["business-best", "scorecard", "rocks", "headlines", "todos", "ids", "conclude"]);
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
    expect(readers).toEqual(["lib/partner/service.server.ts"]);
  });
});
