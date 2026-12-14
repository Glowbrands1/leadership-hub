import { describe, expect, it } from "vitest";

import { copyForMeeting, markSent, sendIssue, sentLabel, type SendIo } from "./send-issue";
import type { Issue, LoadedMeeting } from "./types";

// "Send to meeting" (Marissa, 10 Dec 2026): "if I had something on like the DM L10, I could send it to another meeting
// … then the DMs could talk about it there." Invented issues and people.
const issue = (id: string, extra: Partial<Issue> = {}): Issue => ({ id, title: id, notes: "", resolved: false, ...extra });

function store(meetings: Record<string, Record<string, unknown>>) {
  const state = new Map<string, LoadedMeeting>(Object.entries(meetings).map(([k, doc]) => [k, { version: 1, updatedAt: null, doc }]));
  const saves: string[] = [];
  let interfere: ((key: string) => void) | null = null;
  const io: SendIo = {
    load: async (key) => {
      const m = state.get(key);
      return m ? { ok: true, loaded: structuredClone(m) } : { ok: false };
    },
    save: async (key, version, doc) => {
      interfere?.(key);
      const m = state.get(key)!;
      if (m.version !== version) return { ok: false, stale: true };
      saves.push(key);
      state.set(key, { version: version + 1, updatedAt: null, doc });
      return { ok: true };
    },
  };
  return { io, state, saves, setInterfere: (f: (key: string) => void) => (interfere = f) };
}

const DM = { key: "bcs-dm", name: "BCS DM L10" };
const GM = { key: "bcs-gm", name: "BCS GM L10" };
const NOW = new Date("2026-12-11T15:00:00Z");

describe("send an IDS issue to another meeting", () => {
  it("copies the title, notes and owner onto the other meeting's short-term IDS, marked Sent from the DM L10", async () => {
    const s = store({
      "bcs-dm": { issues: [issue("a", { title: "Buff by You Binder", notes: "Stores missing pages", owner: "Avery Lane", addedBy: "Avery Lane", priorityOrder: 2, term: "long", votes: { u: { rank: 1, name: "X" } }, files: [{ path: "bcs-dm/a/f.pdf", name: "f.pdf" }] })] },
      "bcs-gm": { issues: [issue("g")], todos: [{ id: "t" }] },
    });
    const r = await sendIssue(s.io, { from: DM, to: GM, issueId: "a", by: "Jordan", now: NOW });
    expect(r).toEqual({ ok: true, already: false, sentTo: { meetingKey: "bcs-gm", meetingName: "BCS GM L10", by: "Jordan", at: NOW.toISOString() } });
    const gm = s.state.get("bcs-gm")!.doc as { issues: Issue[]; todos: unknown[] };
    expect(gm.todos).toEqual([{ id: "t" }]);
    expect(gm.issues).toHaveLength(2);
    const copy = gm.issues[1];
    expect(copy).toMatchObject({ title: "Buff by You Binder", notes: "Stores missing pages", owner: "Avery Lane", addedBy: "Avery Lane", resolved: false });
    expect(copy.sentFrom).toEqual({ meetingKey: "bcs-dm", meetingName: "BCS DM L10", issueId: "a", by: "Jordan", at: NOW.toISOString() });
    // Numbers, votes, the long-term list and files stay behind (files live in the DM L10's folder).
    for (const k of ["priorityOrder", "votes", "term", "files"]) expect(copy).not.toHaveProperty(k);
    expect(copy.id).not.toBe("a");
    // The original is untouched by the send itself (the page records sentTo on it).
    expect(s.saves).toEqual(["bcs-gm"]);
    expect(sentLabel("from", copy.sentFrom!)).toBe("Sent from BCS DM L10 by Jordan · Dec 11");
  });

  it("sending the same issue twice adds it once", async () => {
    const s = store({ "bcs-dm": { issues: [issue("a")] }, "bcs-gm": {} });
    await sendIssue(s.io, { from: DM, to: GM, issueId: "a", by: "Jordan" });
    const again = await sendIssue(s.io, { from: DM, to: GM, issueId: "a", by: "Jordan" });
    expect(again).toMatchObject({ ok: true, already: true });
    expect((s.state.get("bcs-gm")!.doc.issues as Issue[]).length).toBe(1);
  });

  it("keeps an edit someone saved to the other meeting meanwhile (retries on the newer version)", async () => {
    const s = store({ "bcs-dm": { issues: [issue("a")] }, "bcs-gm": { issues: [issue("g")] } });
    let once = true;
    s.setInterfere((key) => {
      if (key !== "bcs-gm" || !once) return;
      once = false;
      const m = s.state.get(key)!;
      s.state.set(key, { version: m.version + 1, updatedAt: null, doc: { issues: [...(m.doc.issues as Issue[]), issue("someone-else")] } });
    });
    const r = await sendIssue(s.io, { from: DM, to: GM, issueId: "a", by: "Jordan" });
    expect(r.ok).toBe(true);
    expect((s.state.get("bcs-gm")!.doc.issues as Issue[]).map((i) => i.title)).toEqual(["g", "someone-else", "a"]);
  });

  it("refuses an unsaved issue, the same meeting, and an unreadable target, changing nothing", async () => {
    const s = store({ "bcs-dm": { issues: [issue("a")] } });
    expect(await sendIssue(s.io, { from: DM, to: GM, issueId: "new", by: "J" })).toEqual({ ok: false, message: expect.stringContaining("All changes saved") });
    expect(await sendIssue(s.io, { from: DM, to: DM, issueId: "a", by: "J" })).toMatchObject({ ok: false });
    expect(await sendIssue(s.io, { from: DM, to: GM, issueId: "a", by: "J" })).toEqual({ ok: false, message: expect.stringContaining("BCS GM L10 could not be opened") });
    expect(s.saves).toEqual([]);
  });

  it("markSent keeps one entry per meeting; copyForMeeting drops an empty owner", () => {
    const to = { meetingKey: "bcs-gm", meetingName: "BCS GM L10", by: "J", at: NOW.toISOString() };
    expect(markSent(markSent(issue("a"), to), { ...to, by: "K" }).sentTo).toEqual([{ ...to, by: "K" }]);
    expect(copyForMeeting(issue("a", { owner: "  " }), { meetingKey: "x", meetingName: "X", issueId: "a", by: "J", at: "" }, "id1")).not.toHaveProperty("owner");
  });
});
