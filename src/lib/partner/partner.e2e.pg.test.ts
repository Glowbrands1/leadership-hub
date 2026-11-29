// @vitest-environment node
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mergeThreeWay } from "@/lib/meetings/merge";
import { handlePartnerOp } from "./ops";
import type { PartnerFunction, PartnerRpc } from "./service.server";

/**
 * END TO END: Ask Sunny's partner calls through the REAL operation handler (ops.ts) into the REAL database functions
 * (every L10 migration, in a throwaway local Postgres), next to the Hub's own functions called as a signed-in person.
 * Proves that an edit from Ask Sunny is saved on the Hub's record as a new version attributed to the right person, that
 * a conflicting edit is caught and merges as in the Hub, that End meeting saves the recap, that Restore adds a version,
 * and that a note reaches the bell. Synthetic people only.
 *
 * Runs only under supabase/tests/run_l10_partner_e2e_tests.sh, which starts the database and sets L10_E2E_PG_SOCKET.
 */
const SOCKET = process.env.L10_E2E_PG_SOCKET;
const run = SOCKET ? describe : describe.skip;

/** PostgREST-shaped answers: a set-returning function gives rows, any other its single value. */
const SETS = new Set<PartnerFunction>([
  "l10_partner_history_list",
  "l10_partner_history_range",
  "l10_partner_meeting_people",
  "l10_partner_list_recaps",
  "l10_partner_notifications_list",
  "l10_partner_send_note",
]);

let db: Client;

const rpc: PartnerRpc = async (fn, args) => {
  const names = Object.keys(args);
  const params = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
  const values = names.map((n) => {
    const v = args[n];
    return v !== null && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v) : Array.isArray(v) && n !== "p_recipients" && n !== "p_ids" ? JSON.stringify(v) : v;
  });
  try {
    await db.query("set role service_role");
    const sql = SETS.has(fn) ? `select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) as v from public.${fn}(${params}) t` : `select to_jsonb(public.${fn}(${params})) as v`;
    const res = await db.query(sql, values);
    return { data: res.rows[0]?.v ?? null, error: null };
  } catch (e) {
    return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
  } finally {
    await db.query("reset role");
  }
};

/** The Hub's own path: a function called as the signed-in person (PostgREST sets these claims). */
async function asHubUser<T>(uid: string, sql: string, values: unknown[] = []): Promise<T> {
  await db.query("set role authenticated");
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, role: "authenticated" })]);
  try {
    return (await db.query(sql, values)).rows[0]?.v as T;
  } finally {
    await db.query("reset role");
  }
}

const SUNNY = "ask-sunny";
const call = (body: Record<string, unknown>, nonce = `n${Math.random().toString(36).slice(2).padEnd(18, "0")}`) => handlePartnerOp({ ...body, nonce }, { rpc, partnerId: SUNNY });

const AVA = "00000000-0000-0000-0000-00000000e2e1"; // STC DM member, edits from Ask Sunny
const BEN = "00000000-0000-0000-0000-00000000e2e2"; // STC DM member, edits in the Hub
const ADA = "00000000-0000-0000-0000-00000000e2e3"; // hub admin

run("Ask Sunny → Hub, end to end", () => {
  beforeAll(async () => {
    db = new Client({ host: SOCKET, user: "postgres", database: "hub" });
    await db.connect();
    await db.query(`
      insert into auth.users (id, email, email_confirmed_at) values
        ('${AVA}', 'ava.e2e@example.test', now()), ('${BEN}', 'ben.e2e@example.test', now()), ('${ADA}', 'ada.e2e@example.test', now());
      insert into app.user_roles (user_id, role) values ('${AVA}', 'meeting_stc_dm'), ('${BEN}', 'meeting_stc_dm'), ('${ADA}', 'hub_admin');
      insert into app.person_names (user_id, name) values ('${AVA}', 'Ava Ember'), ('${BEN}', 'Ben Brook'), ('${ADA}', 'Ada Admin');
      create table if not exists app.profiles (user_id uuid primary key references auth.users (id) on delete cascade, display_name text not null);
      insert into app.profiles (user_id, display_name) values ('${AVA}', 'Ava Ember'), ('${BEN}', 'Ben Brook'), ('${ADA}', 'Ada Admin');
    `);
  });
  afterAll(async () => {
    await db?.end();
  });

  it("the calendar op returns the person's upcoming STC DM L10s from the real schedule, and nothing for an unknown email", async () => {
    const res = await call({ op: "calendar", email: "AVA.E2E@example.test", from: "2026-11-30", to: "2026-12-13" });
    expect(res.status).toBe(200);
    // Mondays (Bloom Growth; 20261215120000 moved the STC DM L10 from Tuesdays, on purpose). Since 20261218120000 (the
    // owner, "B") the meetings Ava does not attend are listed too, by name and day only, marked attending false; her own
    // are the STC DM L10s. Changed on purpose.
    const ava = res.body.events as { id: string; meetingKey: string; attending?: boolean }[];
    expect(ava.filter((e) => e.attending !== false).map((e) => e.id)).toEqual(["hub:meeting:stc-dm:2026-11-30", "hub:meeting:stc-dm:2026-12-07"]);
    expect([...new Set(ava.filter((e) => e.attending === false).map((e) => e.meetingKey))].sort()).toEqual(["leadership", "maintenance"]);
    // The owner, 27 Nov 2026: "can u ask it to plot the calendar pls for all meetings recurring DM L10 etc". Since
    // 20261216120000 the hub admin's Ask Sunny calendar also plots the shared Leadership (Mon 9:00) and Maintenance (Wed)
    // L10s, marked to open in the Hub; never a BCS meeting. (It was STC-only before; changed on purpose.)
    const admin = await call({ op: "calendar", email: "ada.e2e@example.test", from: "2026-11-30", to: "2026-12-06" });
    const adminEvents = admin.body.events as { meetingKey: string; date: string; startTime?: string; opensInApp?: boolean }[];
    expect([...new Set(adminEvents.map((e) => e.meetingKey))].sort()).toEqual(["leadership", "maintenance", "stc-dm"]);
    expect(adminEvents.find((e) => e.meetingKey === "leadership")).toMatchObject({ date: "2026-11-30", startTime: "09:00", opensInApp: false });
    expect(adminEvents.find((e) => e.meetingKey === "maintenance")).toMatchObject({ date: "2026-12-02", opensInApp: false });
    expect(adminEvents.find((e) => e.meetingKey === "stc-dm")?.opensInApp).toBeUndefined();
    // Someone with no Hub account sees Ask Sunny's meetings by name and day only: none attending, no team or people.
    const nobody = (await call({ op: "calendar", email: "nobody.e2e@example.test", from: "2026-11-30", to: "2026-12-06" })).body.events as Record<string, unknown>[];
    expect(nobody.every((e) => e.attending === false)).toBe(true);
    expect([...new Set(nobody.map((e) => e.meetingKey))].sort()).toEqual(["leadership", "maintenance", "stc-dm"]);
    // The Hub's own reader, as the signed-in person: their meeting attending, every other one by name and day.
    const mine = await asHubUser<{ key: string; attending: boolean }[]>(BEN, `select public.l10_my_calendar('2026-11-30', '2026-12-06') as v`);
    expect(mine.filter((r) => r.attending).map((r) => r.key)).toEqual(["stc-dm"]);
    expect(mine.filter((r) => !r.attending).every((r) => !("team" in r))).toBe(true);
  });

  it("the meeting-schedules op returns the person's allowlisted L10s with day, length and attendees, and nothing for an unknown email", async () => {
    const res = await call({ op: "meeting-schedules", email: "AVA.E2E@example.test" });
    expect(res.status).toBe(200);
    const meetings = res.body.meetings as { key: string; weekday: number | null; startTime: string | null; minutes: number | null; attendees: string[] }[];
    expect(meetings.map((m) => m.key)).toEqual(["stc-dm"]);
    expect(meetings[0]).toMatchObject({ weekday: 1, startTime: null, minutes: 90 });
    expect(meetings[0].attendees.length).toBeGreaterThan(0);
    // Since 20261216120000: an admin's list adds the shared Leadership and Maintenance L10s (changed on purpose), and
    // the SD L10s with no day are still listed (their weekday null), for the "day not set" list.
    const admin = await call({ op: "meeting-schedules", email: "ada.e2e@example.test" });
    const all = admin.body.meetings as { key: string; weekday: number | null }[];
    expect(all.map((m) => m.key).sort()).toEqual(["leadership", "maintenance", "stc-dm", "stc-sd-one", "stc-sd-three", "stc-sd-two"]);
    expect(all.filter((m) => m.key.startsWith("stc-sd-")).every((m) => m.weekday === null)).toBe(true);
    expect((await call({ op: "meeting-schedules", email: "nobody.e2e@example.test" })).body).toEqual({ ok: true, meetings: [] });
  });

  it("a hub admin sets an SD L10's day and time from Ask Sunny; it is stored in the Hub and every calendar plots it", async () => {
    const set = await call({ op: "set-meeting-schedule", email: "ada.e2e@example.test", key: "stc-sd-three", weekday: 4, time: "15:00", minutes: 60 });
    expect(set).toEqual({ status: 200, body: { ok: true } });
    const plotted = await call({ op: "calendar", email: "ada.e2e@example.test", from: "2026-11-30", to: "2026-12-06" });
    expect((plotted.body.events as { meetingKey: string; date: string; startTime?: string }[]).find((e) => e.meetingKey === "stc-sd-three")).toMatchObject({ date: "2026-12-03", startTime: "15:00" });
    const stored = (await db.query(`select schedule_weekday, to_char(schedule_time, 'HH24:MI') as t from l10.meetings where key = 'stc-sd-three'`)).rows[0];
    expect(stored).toEqual({ schedule_weekday: 4, t: "15:00" });
    // Someone who neither attends that meeting nor is an admin is refused, and nothing changes. (Since 20261217120000 a
    // meeting's attendees may change its time, so this uses the Leadership L10, which Ava does not attend; changed on
    // purpose.)
    expect(await call({ op: "set-meeting-schedule", email: "ava.e2e@example.test", key: "leadership", weekday: 2, time: "08:00", minutes: 90 })).toEqual({ status: 200, body: { ok: false, reason: "forbidden" } });
    expect((await db.query(`select schedule_weekday from l10.meetings where key = 'leadership'`)).rows[0].schedule_weekday).toBe(1);
    // Put it back for the other tests.
    await call({ op: "set-meeting-schedule", email: "ada.e2e@example.test", key: "stc-sd-three", weekday: null, time: null, minutes: 60 });
  });

  it("an attendee changes one date's time from Ask Sunny; the calendar shows it for that date only and the other attendee is told", async () => {
    // The owner, 27 Nov 2026: "ability to edit times pls and make it recurring or just for that specific time and get
    // people notified for time changes if they are attendee for ALL apps".
    await db.query(`delete from app.notifications`);
    const set = await call({ op: "set-meeting-occurrence", email: "AVA.E2E@example.test", key: "stc-dm", date: "2026-11-30", time: "11:30", minutes: null, cancelled: false });
    expect(set).toEqual({ status: 200, body: { ok: true } });
    const cal = await call({ op: "calendar", email: "ben.e2e@example.test", from: "2026-11-30", to: "2026-12-07" });
    const stc = (cal.body.events as { meetingKey: string; date: string; startTime?: string; oneOff?: boolean }[]).filter((e) => e.meetingKey === "stc-dm");
    expect(stc.find((e) => e.date === "2026-11-30")).toMatchObject({ startTime: "11:30", oneOff: true });
    expect(stc.find((e) => e.date === "2026-12-07")?.oneOff).toBeUndefined();
    const notes = (await db.query(`select recipient::text as r, kind, excerpt from app.notifications where kind = 'schedule_changed'`)).rows;
    expect(notes).toEqual([{ r: BEN, kind: "schedule_changed", excerpt: "Mon, Nov 30 only: from time not set · 90 min to 11:30 AM · 90 min" }]);
    // Someone who does not attend it is refused, and nothing changes.
    expect(await call({ op: "set-meeting-occurrence", email: "nobody.e2e@example.test", key: "stc-dm", date: "2026-12-07", time: "08:00", minutes: null, cancelled: false })).toEqual({ status: 200, body: { ok: false, reason: "forbidden" } });
    // Back to the weekly schedule for the other tests.
    await call({ op: "set-meeting-occurrence", email: "ava.e2e@example.test", key: "stc-dm", date: "2026-11-30", time: null, minutes: null, cancelled: false });
  });

  it("an edit made in Ask Sunny is saved on the Hub's record as a new version, attributed to the person, with history", async () => {
    const res = await call({ op: "save", email: "AVA.E2E@example.test", key: "stc-dm", expectedVersion: 0, doc: { todos: [{ id: "t1", text: "Call the landlord", owner: "Ava Ember", done: false }] } });
    expect(res).toMatchObject({ status: 200, body: { ok: true, version: 1 } });
    const row = (await db.query(`select version, updated_by::text as by, data from l10.meeting_state where meeting_key = 'stc-dm'`)).rows[0];
    expect(row).toMatchObject({ version: 1, by: AVA });
    expect(row.data.todos[0].text).toBe("Call the landlord");

    // The Hub reads exactly that record.
    const hub = await asHubUser<{ version: number; data: { todos: { text: string }[] } }>(BEN, `select public.l10_load_meeting('stc-dm') as v`);
    expect(hub.version).toBe(1);
    expect(hub.data.todos[0].text).toBe("Call the landlord");

    // A second edit from Ask Sunny: version 2, and History (through the partner path) says who saved each version.
    expect((await call({ op: "save", email: "ava.e2e@example.test", key: "stc-dm", expectedVersion: 1, doc: { ...row.data, cascade: "Staffing first" } })).body).toMatchObject({ ok: true, version: 2 });
    const history = await call({ op: "history-list", email: "ava.e2e@example.test", key: "stc-dm" });
    expect((history.body.rows as { version: number; savedByName: string; isCurrent: boolean }[]).map((r) => [r.version, r.savedByName, r.isCurrent])).toEqual([
      [2, "Ava Ember", true],
      [1, "Ava Ember", false],
    ]);
  });

  it("an edit made in the Hub shows up through the partner path, and a conflicting save is caught and merges as in the Hub", async () => {
    const base = (await call({ op: "load", email: "ava.e2e@example.test", key: "stc-dm" })).body.loaded as { version: number; doc: Record<string, unknown> };
    // Ben edits in the Hub (his own session): a headline.
    await asHubUser(BEN, `select public.l10_save_meeting('stc-dm', $1, $2::jsonb) as v`, [base.version, JSON.stringify({ ...base.doc, headlines: [{ id: "h1", text: "New salon opening" }] })]);
    // Ava, in Ask Sunny, saves on top of the version she had: refused as stale, with the latest to merge.
    const mine = { ...base.doc, issues: [{ id: "i1", title: "Late openings", resolved: false }] };
    const stale = await call({ op: "save", email: "ava.e2e@example.test", key: "stc-dm", expectedVersion: base.version, doc: mine });
    expect(stale.status).toBe(409);
    const latest = (stale.body as { latest: { version: number; doc: Record<string, unknown> } }).latest;
    expect((latest.doc.headlines as { text: string }[])[0].text).toBe("New salon opening");
    // The page merges item by item (the Hub's mergeThreeWay, as useMeetingSync does) and saves on the latest version.
    const merged = mergeThreeWay(base.doc as never, mine as never, latest.doc as never);
    expect(merged.conflicts).toEqual([]);
    const saved = await call({ op: "save", email: "ava.e2e@example.test", key: "stc-dm", expectedVersion: latest.version, doc: merged.merged as Record<string, unknown> });
    expect(saved.body).toMatchObject({ ok: true, version: latest.version + 1 });
    const final = await asHubUser<{ data: { headlines: unknown[]; issues: unknown[] } }>(BEN, `select public.l10_load_meeting('stc-dm') as v`);
    expect(final.data.headlines).toHaveLength(1);
    expect(final.data.issues).toHaveLength(1);
  });

  it("End meeting from Ask Sunny saves the recap on the Hub, and the recaps list shows it", async () => {
    const recap = { sessionId: "e2e-session-1", cascade: "Staffing first", ratingAvg: 9, durationSeconds: 3600, attendees: [{ name: "Ava Ember", rating: 9 }], openTodos: [], resolvedIssues: [] };
    expect((await call({ op: "end", email: "ava.e2e@example.test", key: "stc-dm", recap })).body).toEqual({ ok: true, created: true });
    expect((await call({ op: "end", email: "ava.e2e@example.test", key: "stc-dm", recap })).body).toEqual({ ok: true, created: false });
    const list = await call({ op: "recaps", email: "ben.e2e@example.test", key: "stc-dm" });
    expect((list.body.recaps as { session_id: string; created_by: string }[]).map((r) => [r.session_id, r.created_by])).toEqual([["e2e-session-1", AVA]]);
  });

  it("End meeting from Ask Sunny saves the meeting notes on the recap (20261205120000), and a recap without notes is the same call as before", async () => {
    const recap = { sessionId: "e2e-session-notes", cascade: "", ratingAvg: null, durationSeconds: 60, attendees: [], openTodos: [], resolvedIssues: [{ title: "Door", owner: "Ava Ember" }], notes: "Notes from Ask Sunny", todosDone: 1, todosTotal: 3 };
    expect((await call({ op: "end", email: "ava.e2e@example.test", key: "stc-dm", recap })).body).toEqual({ ok: true, created: true });
    const rows = (await db.query(`select session_id, notes, todos_done, todos_total, resolved_issues from l10.meeting_recaps where session_id in ('e2e-session-notes', 'e2e-session-1') order by session_id`)).rows;
    expect(rows).toEqual([
      { session_id: "e2e-session-1", notes: null, todos_done: null, todos_total: null, resolved_issues: [] },
      { session_id: "e2e-session-notes", notes: "Notes from Ask Sunny", todos_done: 1, todos_total: 3, resolved_issues: [{ title: "Door", owner: "Ava Ember" }] },
    ]);
    const list = await call({ op: "recaps", email: "ben.e2e@example.test", key: "stc-dm" });
    expect((list.body.recaps as { session_id: string; notes: string | null }[]).find((r) => r.session_id === "e2e-session-notes")?.notes).toBe("Notes from Ask Sunny");
  });

  it("Restore a version is for hub admins only, as in the Hub, and adds a NEW version (never rewrites one)", async () => {
    const before = ((await call({ op: "load", email: "ava.e2e@example.test", key: "stc-dm" })).body.loaded as { version: number }).version;
    expect((await call({ op: "restore-version", email: "ava.e2e@example.test", key: "stc-dm", version: 1 })).body).toEqual({ ok: false, message: "Only a Leadership Hub admin can restore a version." });
    const restored = await call({ op: "restore-version", email: "ada.e2e@example.test", key: "stc-dm", version: 1 });
    expect(restored.body).toEqual({ ok: true, version: before + 1 });
    const now = (await db.query(`select version, updated_by::text as by, data from l10.meeting_state where meeting_key = 'stc-dm'`)).rows[0];
    expect(now).toMatchObject({ version: before + 1, by: ADA });
    expect(now.data.cascade).toBeUndefined(); // version 1's document
    // Every earlier version is still there.
    expect(Number((await db.query(`select count(*) from l10.meeting_state_history where meeting_key = 'stc-dm'`)).rows[0].count)).toBe(before);
  });

  it("a note sent from Ask Sunny's card reaches the person's bell in the Hub", async () => {
    const sent = await call({ op: "send-note", email: "ava.e2e@example.test", key: "stc-dm", recipientIds: [BEN], text: "Please send the plan", ref: "e2e_note_1" });
    expect(sent.body).toEqual({ ok: true, results: [{ id: BEN, name: "Ben Brook", status: "sent" }] });
    const bell = await asHubUser<number>(BEN, `select public.notifications_unread_count() as v`);
    expect(bell).toBeGreaterThanOrEqual(1);
    const notes = await asHubUser<{ kind: string; excerpt: string; actor_name: string }[]>(BEN, `select jsonb_agg(to_jsonb(t)) as v from public.notifications_list() t where t.kind = 'message'`);
    expect(notes.map((n) => [n.kind, n.excerpt, n.actor_name])).toEqual([["message", "Please send the plan", "Ava Ember"]]);
  });

  it("a Hub admin is a note recipient: '@Ada Admin add this to your to do' resolves to them and the note reaches their bell", async () => {
    // QA, 15 Nov 2026: "@Name add to your to do" must give a note card, and Hub admins must resolve as recipients. The
    // admin holds no meeting role, only hub_admin; the people list (and so draftNote's matching) includes them.
    const drafted = await call({ op: "assistant-tool", email: "ava.e2e@example.test", key: "stc-dm", tool: "draftNote", input: { to: ["Ada Admin"], message: "Please add this to your to-do list: confirm the holiday hours" } });
    const card = (drafted.body as { result: { status: string; to: { id: string; name: string }[]; unclear: unknown[] } }).result;
    expect(card).toMatchObject({ status: "draft_not_sent", to: [{ id: ADA, name: "Ada Admin" }], unclear: [] });
    const sent = await call({ op: "send-note", email: "ava.e2e@example.test", key: "stc-dm", recipientIds: [ADA], text: "Please add this to your to-do list: confirm the holiday hours", ref: "e2e_note_admin" });
    expect(sent.body).toEqual({ ok: true, results: [{ id: ADA, name: "Ada Admin", status: "sent" }] });
    const notes = await asHubUser<{ excerpt: string }[]>(ADA, `select jsonb_agg(to_jsonb(t)) as v from public.notifications_list() t where t.kind = 'message'`);
    expect(notes.map((n) => n.excerpt)).toContain("Please add this to your to-do list: confirm the holiday hours");
  });

  it("nothing reaches another meeting: the Leadership L10 is refused for every operation", async () => {
    for (const op of [
      { op: "load", key: "leadership" },
      { op: "save", key: "leadership", expectedVersion: 0, doc: {} },
      { op: "history-list", key: "leadership" },
      { op: "send-note", key: "leadership", recipientIds: [BEN], text: "x", ref: "r1" },
      { op: "restore-version", key: "leadership", version: 1 },
    ]) {
      expect((await call({ ...op, email: "ada.e2e@example.test" })).status).toBe(404);
    }
  });
});
