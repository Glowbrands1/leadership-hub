// @vitest-environment node
import { writeFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handlePartnerOp } from "./ops";
import type { PartnerFunction, PartnerRpc } from "./service.server";

/**
 * ACROSS ALL THREE APPS, END TO END (the owner, 2 Dec 2026: "Audit if it works across pls, once saved in one should be
 * applied to all"). The Leadership L10 is on the Hub's, Ask Sunny's and Ask Bubbles' calendars. Each app saves a change
 * through its real path (the Ask apps through the partner operation handler, ops.ts; the Hub as the signed-in person),
 * into the real database functions (every L10 migration, throwaway local Postgres), and the other two apps read it back
 * through their own readers. Synthetic people only.
 *
 * Runs only under supabase/tests/run_l10_partner_e2e_tests.sh, which starts the database and sets L10_E2E_PG_SOCKET.
 */
const SOCKET = process.env.L10_E2E_PG_SOCKET;
const run = SOCKET ? describe : describe.skip;
let db: Client;

const rpc: PartnerRpc = async (fn: PartnerFunction, args) => {
  const names = Object.keys(args);
  const params = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
  try {
    await db.query("set role service_role");
    const res = await db.query(`select to_jsonb(public.${fn}(${params})) as v`, names.map((n) => args[n]));
    return { data: res.rows[0]?.v ?? null, error: null };
  } catch (e) {
    return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
  } finally {
    await db.query("reset role");
  }
};
async function asHubUser<T>(uid: string, sql: string, values: unknown[] = []): Promise<T> {
  await db.query("set role authenticated");
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, role: "authenticated" })]);
  try {
    return (await db.query(sql, values)).rows[0]?.v as T;
  } finally {
    await db.query("reset role");
  }
}

type App = "ask-sunny" | "ask-bubbles";
const op = (app: App, email: string, body: Record<string, unknown>) =>
  handlePartnerOp({ ...body, email, nonce: `n${Math.random().toString(36).slice(2).padEnd(18, "0")}` }, { rpc, partnerId: app });

const LIA = "00000000-0000-0000-0000-00000000f2e1"; // Leadership attendee, uses Ask Sunny
const LEO = "00000000-0000-0000-0000-00000000f2e2"; // Leadership attendee, uses Ask Bubbles
const LOU = "00000000-0000-0000-0000-00000000f2e3"; // Leadership attendee, uses the Hub
const EMAIL = { [LIA]: "lia.x@example.test", [LEO]: "leo.x@example.test", [LOU]: "lou.x@example.test" };
const FROM = "2026-11-29";
const TO = "2026-12-31";

type Ev = { date?: string; startTime?: string; meetingKey?: string; oneOff?: boolean };
type Row = { key: string; date: string; start_time: string | null; one_off?: boolean };

/** Leadership L10 dates ("2026-12-07 09:00", "+" for one date only) as each app's calendar reader returns them. */
async function datesIn(app: App | "hub", who: string): Promise<string[]> {
  if (app === "hub") {
    const rows = await asHubUser<Row[]>(who, `select to_jsonb(public.l10_my_calendar($1::date, $2::date)) as v`, [FROM, TO]);
    return rows.filter((r) => r.key === "leadership").map((r) => `${r.date} ${r.start_time ?? "-"}${r.one_off ? "+" : ""}`);
  }
  const res = await op(app, EMAIL[who as keyof typeof EMAIL], { op: "calendar", from: FROM, to: TO });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body.events as Ev[]).filter((e) => e.meetingKey === "leadership").map((e) => `${e.date} ${e.startTime ?? "-"}${e.oneOff ? "+" : ""}`);
}
async function scheduleIn(app: App | "hub", who: string) {
  if (app === "hub") {
    const rows = await asHubUser<Record<string, unknown>[]>(who, `select to_jsonb(public.l10_my_meeting_schedules()) as v`);
    const r = rows.find((m) => m.key === "leadership")!;
    return { weekday: r.weekday, time: r.start_time, everyWeeks: r.every_weeks, firstDate: r.first_date };
  }
  const res = await op(app, EMAIL[who as keyof typeof EMAIL], { op: "meeting-schedules" });
  const r = (res.body.meetings as Record<string, unknown>[]).find((m) => m.key === "leadership")!;
  return { weekday: r.weekday, time: r.startTime, everyWeeks: r.everyWeeks, firstDate: r.firstDate };
}
/** What every app shows, side by side. */
const everywhere = async () => ({
  hub: await datesIn("hub", LOU),
  sunny: await datesIn("ask-sunny", LIA),
  bubbles: await datesIn("ask-bubbles", LEO),
});
const notices = async (who: string) =>
  (await db.query(`select excerpt from app.notifications where recipient = $1 and kind = 'schedule_changed' order by created_at, id`, [who])).rows.map((r) => r.excerpt as string);

const SNAP: Record<string, unknown> = {};
let ORIGINAL: Record<string, unknown> | undefined;

run("every 2 weeks and moved dates, across the Hub, Ask Sunny and Ask Bubbles", () => {
  beforeAll(async () => {
    db = new Client({ host: SOCKET, user: "postgres", database: "hub" });
    await db.connect();
    // The Leadership L10 as the migrations left it, put back afterwards (the other end-to-end file shares the database).
    ORIGINAL = (await db.query(`select schedule_weekday, schedule_time, schedule_minutes, schedule_every_weeks, schedule_first_date from l10.meetings where key = 'leadership'`)).rows[0];
    await db.query(`
      insert into auth.users (id, email, email_confirmed_at) values
        ('${LIA}', '${EMAIL[LIA]}', now()), ('${LEO}', '${EMAIL[LEO]}', now()), ('${LOU}', '${EMAIL[LOU]}', now());
      insert into app.user_roles (user_id, role) values ('${LIA}', 'meeting_leadership'), ('${LEO}', 'meeting_leadership'), ('${LOU}', 'meeting_leadership');
      delete from l10.meeting_occurrences where meeting_key = 'leadership';
      update l10.meetings set schedule_weekday = 1, schedule_time = '09:00', schedule_minutes = 90, schedule_every_weeks = 1, schedule_first_date = null where key = 'leadership';
      delete from app.notifications;
    `);
  });
  afterAll(async () => {
    if (db && ORIGINAL) {
      await db.query(`delete from l10.meeting_occurrences where meeting_key = 'leadership'`);
      await db.query(
        `update l10.meetings set schedule_weekday = $1, schedule_time = $2, schedule_minutes = $3, schedule_every_weeks = $4, schedule_first_date = $5 where key = 'leadership'`,
        [ORIGINAL.schedule_weekday, ORIGINAL.schedule_time, ORIGINAL.schedule_minutes, ORIGINAL.schedule_every_weeks, ORIGINAL.schedule_first_date],
      );
      await db.query(`delete from app.user_roles where user_id in ($1, $2, $3)`, [LIA, LEO, LOU]);
      await db.query(`delete from app.notifications where meeting_key = 'leadership'`);
    }
    if (process.env.L10_E2E_SNAPSHOT) writeFileSync(process.env.L10_E2E_SNAPSHOT, JSON.stringify(SNAP, null, 2));
    await db?.end();
  });

  it("starts the same everywhere: every Monday at 9:00", async () => {
    const all = await everywhere();
    expect(all.hub).toEqual(["2026-11-30 09:00", "2026-12-07 09:00", "2026-12-14 09:00", "2026-12-21 09:00", "2026-12-28 09:00"]);
    expect(all.sunny).toEqual(all.hub);
    expect(all.bubbles).toEqual(all.hub);
  });

  it("saved in Ask Sunny (every 2 weeks from Dec 7) → the Hub and Ask Bubbles show only those Mondays; everyone else is told", async () => {
    const saved = await op("ask-sunny", EMAIL[LIA], { op: "set-meeting-schedule", key: "leadership", weekday: 1, time: "09:00", minutes: 90, everyWeeks: 2, firstDate: "2026-12-07" });
    expect(saved.body).toEqual({ ok: true });
    const all = await everywhere();
    expect(all.hub).toEqual(["2026-12-07 09:00", "2026-12-21 09:00"]);
    expect(all.sunny).toEqual(all.hub);
    expect(all.bubbles).toEqual(all.hub);
    for (const app of ["hub", "ask-sunny", "ask-bubbles"] as const) {
      expect(await scheduleIn(app, app === "hub" ? LOU : app === "ask-sunny" ? LIA : LEO)).toEqual({ weekday: 1, time: "09:00", everyWeeks: 2, firstDate: "2026-12-07" });
    }
    expect(await notices(LEO)).toEqual(["Regular schedule: from Mon 9:00 AM · 90 min to every other Mon 9:00 AM · 90 min (from Dec 7)"]);
    expect(await notices(LOU)).toEqual(await notices(LEO));
    expect(await notices(LIA)).toEqual([]);
    SNAP.schedulesSunny = (await op("ask-sunny", EMAIL[LIA], { op: "meeting-schedules" })).body;
    SNAP.calendarBubbles = (await op("ask-bubbles", EMAIL[LEO], { op: "calendar", from: FROM, to: TO })).body;
  });

  it("moved in Ask Bubbles (Mon Dec 21 → Tue Dec 22 at 10:00) → the Hub and Ask Sunny show the new date only", async () => {
    const a = await op("ask-bubbles", EMAIL[LEO], { op: "set-meeting-occurrence", key: "leadership", date: "2026-12-22", time: "10:00", minutes: 90, cancelled: false });
    const b = await op("ask-bubbles", EMAIL[LEO], { op: "set-meeting-occurrence", key: "leadership", date: "2026-12-21", time: null, minutes: null, cancelled: true });
    expect([a.body, b.body]).toEqual([{ ok: true }, { ok: true }]);
    const all = await everywhere();
    expect(all.hub).toEqual(["2026-12-07 09:00", "2026-12-22 10:00+"]);
    expect(all.sunny).toEqual(all.hub);
    expect(all.bubbles).toEqual(all.hub);
    SNAP.calendarSunnyAfterMove = (await op("ask-sunny", EMAIL[LIA], { op: "calendar", from: FROM, to: TO })).body;
  });

  it("changed in the Hub (Every week, Tuesdays 8:30) → both Ask apps show it; the moved date stays", async () => {
    await asHubUser(LOU, `select to_jsonb(public.l10_set_meeting_schedule('leadership', 2::smallint, '08:30'::time, 90::smallint, 1::smallint, null)) as v`);
    const all = await everywhere();
    // Tuesdays now: Dec 22 is a regular date that keeps its own 10:00 (set for that date only).
    expect(all.hub).toEqual(["2026-12-01 08:30", "2026-12-08 08:30", "2026-12-15 08:30", "2026-12-22 10:00+", "2026-12-29 08:30"]);
    expect(all.sunny).toEqual(all.hub);
    expect(all.bubbles).toEqual(all.hub);
    expect(await scheduleIn("ask-bubbles", LEO)).toEqual({ weekday: 2, time: "08:30", everyWeeks: 1, firstDate: null });
  });

  it("one date changed in the Hub (Tue Dec 8 cancelled) → gone in both Ask apps", async () => {
    await asHubUser(LOU, `select to_jsonb(public.l10_set_meeting_occurrence('leadership', '2026-12-08'::date, null, null, true)) as v`);
    const all = await everywhere();
    expect(all.hub).not.toContain("2026-12-08 08:30");
    expect(all.sunny).toEqual(all.hub);
    expect(all.bubbles).toEqual(all.hub);
  });

  it("an Ask app on its older version (no everyWeeks) keeps a fortnightly meeting fortnightly in every app", async () => {
    await op("ask-bubbles", EMAIL[LEO], { op: "set-meeting-schedule", key: "leadership", weekday: 2, time: "08:30", minutes: 90, everyWeeks: 2, firstDate: "2026-12-01" });
    await op("ask-sunny", EMAIL[LIA], { op: "set-meeting-schedule", key: "leadership", weekday: 2, time: "09:15", minutes: 90 });
    for (const app of ["hub", "ask-sunny", "ask-bubbles"] as const) {
      expect(await scheduleIn(app, app === "hub" ? LOU : app === "ask-sunny" ? LIA : LEO)).toEqual({ weekday: 2, time: "09:15", everyWeeks: 2, firstDate: "2026-12-01" });
    }
    const all = await everywhere();
    expect(all.sunny).toEqual(all.hub);
    expect(all.bubbles).toEqual(all.hub);
    expect(all.hub.filter((d) => d.endsWith("09:15"))).toEqual(["2026-12-01 09:15", "2026-12-15 09:15", "2026-12-29 09:15"]);
  });
});
