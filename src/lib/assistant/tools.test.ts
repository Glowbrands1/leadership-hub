/* eslint-disable @typescript-eslint/no-explicit-any -- tool results are asserted structurally in tests */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rateLimit, resetRateLimit } from "./ratelimit";
import { estimateCost, resolveModel } from "./config";
import { FIXTURE_MEETINGS, fixtureDoc } from "../meetings/fixture";
import type { RecapRow } from "../meetings/types";
import sample from "../salon/sample-dataset.json";
import type { SalonDataset } from "../salon/types";
import { daysUntil, makeAppTools, pickMeetingDetails, summarizeRecaps, summarizeSalons, type AppLoaders, type ToolResult } from "./app-tools";
import type { MeetingDetails } from "../calendar/schedules";
import type { LoadedCatalog } from "../ai-training/data.server";

/** Invented people only (the repository is public). */
const SCHEDULES: MeetingDetails[] = [
  { key: "bcs-dm", name: "BCS DM L10", team: "BCS District Managers", weekday: 2, startTime: "10:00", minutes: 90, leader: "Pat Example", attendees: ["Pat Example", "Sam Sample", "Sally Sample"], href: "/meetings/bcs-dm" },
  { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", weekday: 1, startTime: null, minutes: 90, leader: "Robin Test", attendees: ["Robin Test", "Lee Demo"], href: "/meetings/stc-dm" },
  { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: null, startTime: null, minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo"], href: "/meetings/stc-sd-one" },
];

const RECAPS: RecapRow[] = [
  { id: "a", meeting_key: "leadership", session_id: "s1", held_at: "2026-11-02T15:00:00Z", rating_avg: 10, attendee_count: 3, duration_seconds: 4560, cascade: "Cascade A", attendees: [{ name: "Curt Bowen", rating: 10 }], open_todos: [{ text: "Call landlord", owner: "Marissa", dueDate: "2026-11-09" }], resolved_issues: ["company rocks?", "Tiffany AI"] },
  { id: "b", meeting_key: "leadership", session_id: "s2", held_at: "2026-10-26T15:00:00Z", rating_avg: 10, attendee_count: 3, duration_seconds: 3600, cascade: null, attendees: [], open_todos: [], resolved_issues: ["Chat Renewal"] },
  { id: "c", meeting_key: "leadership", session_id: "s3", held_at: "2026-10-19T15:00:00Z", rating_avg: 9, attendee_count: 3, duration_seconds: 3600, cascade: null, attendees: [], open_todos: [], resolved_issues: [], deleted_at: "2026-10-20T00:00:00Z" },
];

/* AI Training: synthetic program (example titles only). */
const TRAINING: LoadedCatalog = {
  canEdit: false,
  tracks: [{ id: "t1", slug: "example-track", title: "Example Track", sortOrder: 1 }],
  modules: [{ id: "m1", trackId: "t1", slug: "module-1-basics", title: "Module 1: Basics", sortOrder: 1, adminOnly: false }],
  lessons: [
    { id: "l1", trackId: "t1", moduleId: "m1", slug: "make-it-prove-it", title: "Make It Prove It", summary: "Ask for sources.", weekNumber: 3, sortOrder: 1, status: "published", publishedAt: null },
    { id: "l2", trackId: "t1", moduleId: "m1", slug: "example-lesson-two", title: "Example lesson two", summary: null, weekNumber: 4, sortOrder: 2, status: "published", publishedAt: null },
  ],
};
const TRAINING_PAGES = [{ key: "policy", title: "AI Access & Use Policy", bodyMd: "Use approved tools only (example).", updatedAt: null }];
const TRAINING_MINE = [
  { id: "s1", lessonId: "l1", lessonTitle: "Make It Prove It", lessonHref: "/ai-training/example-track/make-it-prove-it", userName: "Pat Example", title: "My first try", body: "Example", linkUrl: null, files: [], status: "changes_requested" as const, feedback: "Add the sources you got.", reviewedByName: "Sam Sample", reviewedAt: "2026-11-20T15:00:00Z", createdAt: "2026-11-19T15:00:00Z" },
];

const loaders = (over: Partial<AppLoaders> = {}): AppLoaders => ({
  listMeetings: async () => ({ ok: true, meetings: FIXTURE_MEETINGS }),
  loadMeeting: async (key) => ({ ok: true, loaded: { version: 3, updatedAt: "2026-11-05T10:00:00Z", doc: fixtureDoc(key) ?? {} } }),
  listRecaps: async () => ({ ok: true, recaps: RECAPS }),
  loadSalons: async () => ({ ok: true, data: sample as unknown as SalonDataset }),
  loadTracker: async () => ({ ok: true, doc: { schema: 2, goals: ["Example"] }, updatedAt: null }),
  loadCalendar: async (from, to) => ({ ok: true, view: { from, to, events: [], notes: [] } }),
  loadMeetingSchedules: async () => ({ ok: true, meetings: SCHEDULES }),
  loadAiTraining: async () => ({ ok: true, catalog: TRAINING, pages: TRAINING_PAGES, mine: TRAINING_MINE, review: null }),
  loadAiTrainingLesson: async (trackSlug, slug) => {
    const lesson = TRAINING.lessons.find((l) => l.slug === slug);
    const track = TRAINING.tracks.find((t) => t.slug === trackSlug);
    return { ok: true, view: lesson && track ? { track, module: TRAINING.modules[0], lesson: { ...lesson, bodyMd: "## Objective\nExample objective text.", updatedAt: "" } } : null };
  },
  listMeetingPeople: async () => [
    { id: "u-pat", name: "Pat Example" },
    { id: "u-sam", name: "Sam Sample" },
    { id: "u-sal", name: "Sally Sample" },
  ],
  ...over,
});
const run = async (tools: ReturnType<typeof makeAppTools>, name: keyof ReturnType<typeof makeAppTools>, input: unknown) =>
  (tools[name].execute as (i: unknown, o: unknown) => Promise<{ source: string; href: string; data: any }>)(input, { toolCallId: "t", messages: [] });

describe("live app tools", () => {
  // "Send to meeting" (Marissa, 10 Dec 2026): the assistant can say an issue was sent from, or to, another meeting.
  it("getMeeting issues: says which meeting an issue was sent from and to", async () => {
    const doc = {
      issues: [
        { id: "a", title: "Binder pages", notes: "", resolved: false, sentFrom: { meetingKey: "bcs-dm", meetingName: "BCS DM L10", issueId: "x", by: "Pat", at: "2026-12-11T15:00:00Z" } },
        { id: "b", title: "Scent boosters", notes: "", resolved: false, sentTo: [{ meetingKey: "bcs-gm", meetingName: "BCS GM L10", by: "Pat", at: "2026-12-11T15:00:00Z" }] },
      ],
    };
    const t = makeAppTools(loaders({ loadMeeting: async () => ({ ok: true, loaded: { version: 1, updatedAt: null, doc } }) }));
    const r = await run(t, "getMeeting", { part: "issues" });
    expect(r.data.open).toEqual([expect.objectContaining({ issue: "Binder pages", sentFrom: "BCS DM L10" }), expect.objectContaining({ issue: "Scent boosters", sentTo: ["BCS GM L10"] })]);
  });

  it("getMeeting defaults to Leadership and reads every part from the live document", async () => {
    const t = makeAppTools(loaders());
    const overview = await run(t, "getMeeting", {});
    expect(overview.href).toBe("/meetings/leadership");
    expect(overview.data.meeting).toBe(FIXTURE_MEETINGS.find((m) => m.key === "leadership")!.name);
    expect(overview.data.meetingsAvailable.length).toBe(FIXTURE_MEETINGS.length);
    for (const part of ["scorecard", "rocks", "todos", "issues", "headlines", "plan", "seats"]) {
      const r = await run(t, "getMeeting", { part });
      expect(r.data.error).toBeUndefined();
    }
    expect((await run(t, "getMeeting", { part: "plan" })).href).toBe("/business-plan");
    expect((await run(t, "getMeeting", { part: "seats" })).href).toBe("/org-chart");
  });

  it("getMeeting refuses the Business Plan and seats of the STC DM L10 (it has no Reference), and still reads the rest", async () => {
    const t = makeAppTools(loaders());
    for (const part of ["plan", "seats"]) {
      const r = await run(t, "getMeeting", { meeting: "stc-dm", part });
      expect(r.data.error).toMatch(/has no (Business Plan|Accountability Chart)/);
      expect(r.data.businessPlan ?? r.data.seats).toBeUndefined();
    }
    expect((await run(t, "getMeeting", { meeting: "stc-dm", part: "rocks" })).data.error).toBeUndefined();
    // The Leadership L10 is unchanged.
    expect((await run(t, "getMeeting", { meeting: "leadership", part: "plan" })).data.businessPlan).toBeDefined();
  });

  it("getMeeting finds a meeting by name and reports unknown or forbidden ones", async () => {
    const t = makeAppTools(loaders());
    expect((await run(t, "getMeeting", { meeting: "stc-dm" })).href).toBe("/meetings/stc-dm");
    expect((await run(t, "getMeeting", { meeting: "Atlantis" })).data.error).toMatch(/No meeting/);
    const denied = makeAppTools(loaders({ loadMeeting: async () => ({ ok: false, reason: "unavailable" }) }));
    expect((await run(denied, "getMeeting", {})).data.error).toMatch(/could not be loaded/);
  });

  it("getMeetingRecaps: newest first, a date picks that meeting, deleted recaps never show", async () => {
    const t = makeAppTools(loaders());
    const nov2 = await run(t, "getMeetingRecaps", { date: "2026-11-02" });
    expect(nov2.data.recaps).toHaveLength(1);
    expect(nov2.data.recaps[0]).toMatchObject({ rating: 10, minutes: 76, issuesSolved: ["company rocks?", "Tiffany AI"] });
    expect(nov2.data.recaps[0].openTodos[0]).toBe("Call landlord (Marissa), due 2026-11-09");
    expect(nov2.href).toBe("/meetings/recaps?meeting=leadership");
    expect(summarizeRecaps(RECAPS, { limit: 10 }).map((r) => r.held.slice(0, 10))).toEqual(["2026-11-02", "2026-10-26"]);
    expect((await run(t, "getMeetingRecaps", { date: "2020-01-01" })).data.error).toMatch(/No recap saved for 2020-01-01/);
  });

  // QA run-through (18 Nov 2026) of the BCS GM L10 assistant, in the Hub and Ask Bubbles: "the Nov 10 meeting has no overall
  // rating saved" although the page shows 10, and "the most recent GM meeting was Nov 10, not last week". The owner: "the
  // timezone for all should be in CT".
  it("getMeetingRecaps: the average rating from the attendees when none is saved, and the day and time in Central", () => {
    const gm: RecapRow[] = [
      { id: "g1", meeting_key: "bcs-gm", session_id: "bloom-mi1", held_at: "2026-11-10T20:34:11Z", rating_avg: null, attendee_count: 3, duration_seconds: 1815, cascade: "", attendees: [{ name: "Store A", rating: 10 }, { name: "Leader", rating: null }, { name: "Store B", rating: 10 }], open_todos: [], resolved_issues: [{ owner: "A", title: "One" }, { owner: "B", title: "Two" }] },
      // 8:30 PM CT on Mon 9 Nov is already the 10th in UTC.
      { id: "g2", meeting_key: "bcs-gm", session_id: "s-late", held_at: "2026-11-10T02:30:00Z", rating_avg: 9, attendee_count: 1, duration_seconds: 600, cascade: "", attendees: [], open_todos: [], resolved_issues: [] },
    ];
    const [nov10] = summarizeRecaps(gm, { date: "2026-11-10", limit: 6 });
    expect(nov10.rating).toBe(10);
    expect(nov10.issuesSolvedCount).toBe(2);
    expect(nov10.ratedCount).toBe("2 of 3 rated");
    expect(nov10.heldDate).toBe("2026-11-10");
    expect(nov10.heldCentral).toBe("Tue, Nov 10, 2026, 2:34 PM CT");
    expect(summarizeRecaps(gm, { date: "2026-11-10", limit: 6 })).toHaveLength(1);
    expect(summarizeRecaps(gm, { date: "2026-11-09", limit: 6 }).map((r) => r.heldDate)).toEqual(["2026-11-09"]);
  });

  // The owner via QA (18 Nov 2026): "It solved 11 issues" listed 8 issues plus "Three shout-outs" inside the issues list.
  it("getMeetingRecaps: shout-outs closed in Bloom are listed apart, so the issues solved add up to their count", () => {
    const gm: RecapRow[] = [{ id: "g", meeting_key: "bcs-gm", session_id: "bloom-mi9", held_at: "2026-11-10T20:34:11Z", rating_avg: 10, attendee_count: 1, duration_seconds: 60, cascade: "", attendees: [], open_todos: [], resolved_issues: [{ owner: "A", title: "How to organize pick up orders" }, { owner: "B", title: "Shout out to Bellevue for helping!" }, { owner: "B", title: "Shout-out to Kearney" }, { owner: "C", title: "Laundry Sale Feedback" }] }];
    const [r] = summarizeRecaps(gm, { limit: 6 });
    expect(r.issuesSolvedCount).toBe(2);
    expect(r.issuesSolved).toEqual(["How to organize pick up orders (A)", "Laundry Sale Feedback (C)"]);
    expect(r.shoutOuts).toEqual(["Shout out to Bellevue for helping! (B)", "Shout-out to Kearney (B)"]);
    expect(r.closedInMeetingTotal).toBe(4);
  });

  // QA (18 Nov 2026): the assistant said the BCS DM L10 "meets Tuesdays for 90 minutes"; the meetings list says 70 min.
  it("getMeeting overview gives the same length the meetings list shows (the agenda's total)", async () => {
    const t = makeAppTools(loaders());
    const res = await run(t, "getMeeting", { meeting: "bcs-dm" });
    expect(res.data.cadence).not.toMatch(/90 min/);
    expect(res.data.cadence).toMatch(/70 min/);
  });

  it("getSalonDetails: overview, leases and HVAC from the dataset, one salon in full", async () => {
    const ds = sample as unknown as SalonDataset;
    const code = Object.keys(ds.SALONS)[0];
    expect(summarizeSalons(ds, "overview")).toHaveLength(Object.keys(ds.SALONS).length);
    const one = summarizeSalons(ds, "leases", code) as any[];
    expect(one).toHaveLength(1);
    expect(summarizeSalons(ds, "hvac", code)[0]).toHaveProperty("units");
    const t = makeAppTools(loaders({ loadSalons: async () => ({ ok: false, reason: "Salon Details is locked for this person." }) }));
    expect((await run(t, "getSalonDetails", { part: "leases" })).data.error).toMatch(/locked/);
  });

  // A leadership request (16 Nov 2026): the assistant should know everything Salon Details and Leases show, e.g. what is
  // expiring and how big a room is.
  it("getSalonDetails: rooms with dimensions and beds, data gaps, lease actions and billbacks", () => {
    const ds = sample as unknown as SalonDataset;
    const code = Object.keys(ds.SALONS)[0];
    const [rooms] = summarizeSalons(ds, "rooms", code) as any[];
    expect(rooms.code).toBe(code);
    expect(rooms.rooms.length).toBe(ds.SALONS[code].rooms.length);
    const withBed = rooms.rooms.find((r: any) => r.beds.length > 0);
    expect(withBed.dimensions).toBeTruthy();
    expect(withBed.beds[0]).toHaveProperty("serial");
    expect(withBed.beds[0]).toHaveProperty("model");
    expect(rooms).toHaveProperty("fixtures");
    const [gaps] = summarizeSalons(ds, "gaps", code) as any[];
    expect(gaps.dataGaps).toEqual(ds.SALONS[code].gaps);
    const [all] = summarizeSalons(ds, "actions", undefined, "2026-09-01") as any[];
    expect(all.leaseActions).toHaveLength(ds.ACTIONS.length);
    expect(all.billbacks).toHaveLength(ds.BILLBACKS.length);
    expect(all.leaseActions[0].daysUntilDue).toBe(daysUntil(ds.ACTIONS[0].due, "2026-09-01"));
  });

  it("getSalonDetails: days left on each lease, and withinDays lists only what is expiring, soonest first", async () => {
    expect(daysUntil("2026-11-26", "2026-11-16")).toBe(10);
    expect(daysUntil("2026-11-06", "2026-11-16")).toBe(-10);
    expect(daysUntil("TBD", "2026-11-16")).toBeNull();
    const ds = sample as unknown as SalonDataset;
    const today = "2026-11-16";
    const leases = summarizeSalons(ds, "leases", undefined, today) as any[];
    const withLease = leases.filter((l) => l.expires);
    expect(withLease.every((l) => l.daysUntilExpiry === daysUntil(l.expires, today))).toBe(true);
    const soon = summarizeSalons(ds, "leases", undefined, today, 365) as any[];
    const first = (r: any) => Math.min(...[r.daysUntilExpiry, r.daysUntilNoticeDeadline].filter((v) => typeof v === "number"));
    expect(soon.every((r) => first(r) <= 365)).toBe(true);
    expect(soon.map(first)).toEqual([...soon.map(first)].sort((a, b) => a - b));
    expect(soon.length).toBeLessThan(leases.length + 1);
    const t = makeAppTools(loaders());
    const r = await run(t, "getSalonDetails", { part: "leases", withinDays: 0 });
    expect(r.data.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("getTracker returns the live tracker document", async () => {
    const r = await run(makeAppTools(loaders()), "getTracker", {});
    expect(r).toMatchObject({ source: "Quarterly Tracker", href: "/meetings/tracker", data: { tracker: { schema: 2 } } });
  });
});

describe("only attendees (and admins) open a meeting (the owner, 27 Nov 2026)", () => {
  it('getMeeting on a real meeting the person may not open: "You are not an attendee of this meeting", none of its content', async () => {
    const onlyStc = loaders({ listMeetings: async () => ({ ok: true, meetings: FIXTURE_MEETINGS.filter((m) => m.key === "stc-dm") }) });
    const r = await run(makeAppTools(onlyStc), "getMeeting", { meeting: "Leadership L10", part: "issues" });
    expect(r.data.error).toMatch(/^You are not an attendee of this meeting\./);
    expect(JSON.stringify(r.data)).not.toMatch(/issue|scorecard/i);
  });
  it("an admin who is not an attendee opens it: the database lists every meeting for them, so the tool reads it", async () => {
    const r = await run(makeAppTools(loaders()), "getMeeting", { meeting: "Leadership L10", part: "overview" });
    expect(r.data.error).toBeUndefined();
  });
});

describe("getMeetingDetails", () => {
  it("answers who is in a meeting and when it meets, by the name the person used", async () => {
    const r = await run(makeAppTools(loaders()), "getMeetingDetails", { meeting: "the BCS DM L10" });
    expect(r.source).toBe("BCS DM L10, details");
    expect(r.data.meetings).toEqual([expect.objectContaining({ name: "BCS DM L10", day: "Tuesday", time: "10:00", minutes: 90, leader: "Pat Example", attendees: ["Pat Example", "Sam Sample", "Sally Sample"] })]);
    expect(r.data.timeZone).toBe("Central (CT)");
  });

  it("says a time or day is not set instead of guessing one", async () => {
    const t = makeAppTools(loaders());
    const stc = await run(t, "getMeetingDetails", { meeting: "stc dm" });
    expect(stc.data.meetings).toEqual([expect.objectContaining({ key: "stc-dm", day: "Monday", time: null })]);
    const all = await run(t, "getMeetingDetails", {});
    expect(all.data.meetings).toHaveLength(3);
    expect(all.data.meetings.find((m: any) => m.key === "stc-sd-one")).toMatchObject({ day: null, time: null });
    expect(all.data.note).toMatch(/no day set/);
  });

  it("names the meetings the person can open when the one asked for is not a meeting at all", async () => {
    const r = await run(makeAppTools(loaders()), "getMeetingDetails", { meeting: "Budget sync" });
    expect(r.data.error).toMatch(/No L10 this person can open matches/);
    expect(r.data.meetings).toEqual(["BCS DM L10", "STC DM L10", "Example SD L10"]);
  });

  /*
   * The owner, 27 Nov 2026: "make sure only attendees of that meeting can access that page, if not attendee it will show
   * "you are not an attendee of this meeting"". A real meeting the person may not open (the Leadership L10 here) is
   * that exact sentence and nothing else: no time, no attendees. (Before, it listed the person's own meetings with "No
   * L10 this person can open matches"; changed on purpose.)
   */
  it('a non-attendee asking about a real meeting gets "You are not an attendee of this meeting", and no details', async () => {
    const r = await run(makeAppTools(loaders()), "getMeetingDetails", { meeting: "Leadership" });
    expect(r.data.error).toMatch(/^You are not an attendee of this meeting\./);
    expect(r.data.meetings).toBeUndefined();
    expect(JSON.stringify(r.data)).not.toMatch(/09:00|Curt|attendees"/);
  });

  it("reports an unreadable schedule plainly", async () => {
    const r = await run(makeAppTools(loaders({ loadMeetingSchedules: async () => ({ ok: false, reason: "forbidden" }) })), "getMeetingDetails", {});
    expect(r.data.error).toMatch(/does not have access/);
  });

  it("matches a meeting by key or name, exact first", () => {
    expect(pickMeetingDetails(SCHEDULES, "bcs-dm").map((m) => m.key)).toEqual(["bcs-dm"]);
    expect(pickMeetingDetails(SCHEDULES, "BCS DM").map((m) => m.key)).toEqual(["bcs-dm"]);
    expect(pickMeetingDetails(SCHEDULES, "dm").map((m) => m.key)).toEqual(["bcs-dm", "stc-dm"]);
    expect(pickMeetingDetails(SCHEDULES).length).toBe(3);
  });
});

describe("getAiTraining (the AI Training pages)", () => {
  it("lists every track, module and lesson with its link, and the person's own submissions", async () => {
    const r = (await run(makeAppTools(loaders()), "getAiTraining", {})) as ToolResult;
    expect(r.href).toBe("/ai-training");
    const data = r.data as { tracks: { track: string; groups: { module: string; lessons: { title: string; href: string; lessonNumber: number }[] }[] }[]; mySubmissions: { status: string; feedback: string }[]; editor?: boolean };
    expect(data.tracks[0].track).toBe("Example Track");
    expect(data.tracks[0].groups[0].module).toBe("Module 1: Basics");
    expect(data.tracks[0].groups[0].lessons[0]).toMatchObject({ title: "Make It Prove It", lessonNumber: 3, href: "/ai-training/example-track/make-it-prove-it" });
    expect(data.mySubmissions[0]).toMatchObject({ status: "Changes requested", feedback: "Add the sources you got." });
    expect(data.editor).toBeUndefined();
  });

  it("reads one lesson's text by words of its title, with the person's submissions to it", async () => {
    const r = (await run(makeAppTools(loaders()), "getAiTraining", { part: "lesson", lesson: "prove it" })) as ToolResult;
    expect(r.href).toBe("/ai-training/example-track/make-it-prove-it");
    expect(r.data).toMatchObject({ title: "Make It Prove It", text: expect.stringContaining("Example objective text."), mySubmissions: [{ title: "My first try" }] });
  });

  it("reads the AI policy, and says when a page is not written", async () => {
    const tools = makeAppTools(loaders());
    expect(((await run(tools, "getAiTraining", { part: "policy" })) as ToolResult).data).toMatchObject({ text: expect.stringContaining("approved tools") });
    expect(((await run(tools, "getAiTraining", { part: "best_practices" })) as ToolResult).data).toMatchObject({ error: expect.any(String) });
  });

  it("gives editors everyone's submissions and the count waiting for review; others only their own", async () => {
    const pending = { ...TRAINING_MINE[0], id: "s2", userName: "Sam Sample", status: "pending" as const, feedback: "" };
    const editor = loaders({ loadAiTraining: async () => ({ ok: true, catalog: { ...TRAINING, canEdit: true }, pages: [], mine: [], review: [pending, TRAINING_MINE[0]] }) });
    const r = (await run(makeAppTools(editor), "getAiTraining", { part: "submissions" })) as ToolResult;
    expect(r.data).toMatchObject({ waitingForReview: 1, everyone: [{ person: "Sam Sample", status: "Waiting for review" }, { person: "Pat Example" }] });
    const own = (await run(makeAppTools(loaders()), "getAiTraining", { part: "submissions" })) as ToolResult;
    expect(own.data).not.toHaveProperty("everyone");
  });

  // 7 Dec 2026, a manager: "I can see the option to submit, but I cannot attach a document." Files can now be attached; a
  // reviewer asking the assistant whether the Lesson 4 document came in must get the file's name, not just the title.
  it("tells a reviewer which files a submission was sent with (and its link)", async () => {
    const withFile = { ...TRAINING_MINE[0], id: "s3", userName: "Robin Example", status: "pending" as const, feedback: "", linkUrl: "https://example.test/chat", files: [{ name: "Lesson 4.docx", path: "00000000-0000-4000-8000-0000000000e1/abcdef123456-Lesson_4.docx", size: 48213 }] };
    const editor = loaders({ loadAiTraining: async () => ({ ok: true, catalog: { ...TRAINING, canEdit: true }, pages: [], mine: [], review: [withFile] }) });
    const r = (await run(makeAppTools(editor), "getAiTraining", { part: "submissions" })) as ToolResult;
    expect(r.data).toMatchObject({ everyone: [{ person: "Robin Example", attachedFiles: ["Lesson 4.docx"], link: "https://example.test/chat" }] });
    expect(JSON.stringify(r.data)).not.toContain("abcdef123456"); // the storage path never reaches the model
  });

  // Madeline, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its not showing on my leadership hub. can you
  // ensure these are all connected?" The assistant reads the same merged list as Manage training.
  it("gives a reviewer the work submitted in Ask Sunny and Ask Bubbles, marked, and says when an app could not be read", async () => {
    const sunny = { ...TRAINING_MINE[0], id: "s4", source: "sunny" as const, userName: "Dana Whitlock", status: "pending" as const, feedback: "", lessonTitle: "Lesson 21: Prompts" };
    const editor = loaders({ loadAiTraining: async () => ({ ok: true, catalog: { ...TRAINING, canEdit: true }, pages: [], mine: [], review: [sunny], remoteProblems: ["Ask Bubbles could not be reached just now. Try again in a minute."] }) });
    const r = (await run(makeAppTools(editor), "getAiTraining", { part: "submissions" })) as ToolResult;
    expect(r.data).toMatchObject({ waitingForReview: 1, everyone: [{ person: "Dana Whitlock", submittedIn: "Ask Sunny", lesson: "Lesson 21: Prompts" }], notReadable: [expect.stringContaining("Ask Bubbles")] });
  });

  it("says plainly when the person has no access", async () => {
    const r = (await run(makeAppTools(loaders({ loadAiTraining: async () => ({ ok: false, reason: "forbidden" }) })), "getAiTraining", {})) as ToolResult;
    expect(r.data).toMatchObject({ error: expect.stringContaining("does not have access") });
  });
});

describe("assistant is read-only", () => {
  it("exposes only get* tools and draftNote (which only drafts): no write, update, delete, email or notify", () => {
    const names = Object.keys(makeAppTools(loaders()));
    // 26 Nov 2026: getMeetingDetails (each L10's day, time, length and attendees) is added on purpose; it only reads.
    // 30 Nov 2026: getAiTraining (the AI Training pages) is added on purpose; it only reads.
    expect(names.sort()).toEqual(["draftNote", "draftReminder", "getAiTraining", "getCalendar", "getMeeting", "getMeetingDetails", "getMeetingRecaps", "getSalonDetails", "getTracker"]);
    for (const n of names) expect(n).not.toMatch(/write|update|set|add|create|delete|remove|send|email|notify|save|mutate/i);
  });

  it("the live loaders are read functions only", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/assistant/app-loaders.server.ts"), "utf8");
    expect(src).not.toMatch(/\b(saveMeeting|saveTracker|deleteRecap|endMeeting|insert|upsert|update)\b|SERVICE_ROLE|service_role/);
    const tools = readFileSync(join(process.cwd(), "src/lib/assistant/app-tools.ts"), "utf8");
    expect(tools).not.toMatch(/\.rpc\(|fetch\(|createClient|SERVICE_ROLE/);
    // Only the person's Send press on the note card sends a note: the tools cannot reach the send path.
    expect(tools).not.toMatch(/sendNote|send_note|notifications\/actions|notifications\/data/);
  });

  it("route registers only the live read tools, the Reporting lookup and Anthropic web tools", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/assistant/route.ts"), "utf8");
    expect(src).toMatch(/\.\.\.makeAppTools\(appLoaders\)/);
    expect(src.match(/tools: \{[\s\S]*?\n    \},/)![0]).not.toMatch(/write|update|delete|email|notify/i);
  });

  it("no demo data: the old mock report tools are gone", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/assistant/route.ts"), "utf8");
    expect(src).not.toMatch(/reportTools|lib\/assistant\/tools/);
  });

  it("system prompt goes in `instructions` (AI SDK 7 rejects system messages in `messages` with AI_InvalidPromptError)", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/assistant/route.ts"), "utf8");
    expect(src).toMatch(/instructions: system,/);
    expect(src).not.toMatch(/messages: \[system/);
  });

  it("route registers the real Reporting lookup through the Reporting page's own loader", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/assistant/route.ts"), "utf8");
    expect(src).toMatch(/getSalonReports: makeReportingTool\(loadReporting\)/);
  });
});

describe("config + rate limit", () => {
  it("resolveModel: env default, Opus for Deep think", () => {
    expect(resolveModel(false, undefined)).toBe("claude-sonnet-5-5");
    expect(resolveModel(false, "claude-sonnet-5-5")).toBe("claude-sonnet-5-5");
    expect(resolveModel(true, "claude-sonnet-5-5")).toBe("claude-opus-5-5");
  });

  it("estimateCost: Sonnet $2/$10 and Opus $4/$20 per M tokens", () => {
    expect(estimateCost("claude-sonnet-5-5", { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(12);
    expect(estimateCost("claude-opus-5-5", { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(24);
  });

  it("rateLimit blocks after max within the window and recovers", () => {
    resetRateLimit();
    const cfg = { windowMs: 1000, max: 2 };
    expect(rateLimit("a", cfg, 0).ok).toBe(true);
    expect(rateLimit("a", cfg, 10).ok).toBe(true);
    expect(rateLimit("a", cfg, 20).ok).toBe(false);
    expect(rateLimit("b", cfg, 20).ok).toBe(true);
    expect(rateLimit("a", cfg, 1500).ok).toBe(true);
  });
});

describe("draftNote: prepares a note card, never sends", () => {
  const draft = (input: unknown, over: Partial<AppLoaders> = {}) =>
    (makeAppTools(loaders(over)).draftNote.execute as (i: unknown, o: unknown) => Promise<any>)(input, { toolCallId: "t", messages: [] });
  it("matches names on the meeting's member list and returns an unsent draft with everyone who can receive it", async () => {
    const r = await draft({ to: ["Pat", "Sample"], message: "  Please review the Lawrence lease before Tuesday.  " });
    expect(r.status).toBe("draft_not_sent");
    expect(r.meeting.key).toBe("leadership");
    expect(r.to).toEqual([{ id: "u-pat", name: "Pat Example" }]);
    // "Sample" is two people's last name: left for the person to pick, never guessed.
    expect(r.unclear).toEqual([{ asked: "Sample", options: [{ id: "u-sam", name: "Sam Sample" }, { id: "u-sal", name: "Sally Sample" }] }]);
    expect(r.message).toBe("Please review the Lawrence lease before Tuesday.");
    expect(r.people.map((p: { id: string }) => p.id)).toEqual(["u-pat", "u-sam", "u-sal"]);
  });
  it('"@Quinn Harper add to your to do": the description says to draft at once, and a Hub admin on the people list resolves (QA, 15 Nov 2026)', async () => {
    const d = makeAppTools(loaders()).draftNote.description ?? "";
    expect(d).toMatch(/call this in the same reply without asking for details first/);
    expect(d).toContain("Please add this to your to-do list: …");
    expect(d).toMatch(/at most one short follow-up question/);
    expect(d).toMatch(/does NOT send anything/);
    // The people list comes from the database (l10_meeting_people), which adds hub_admin holders to every meeting's list;
    // draftNote matches against that list as given, with no members-only filter of its own.
    const people = [{ id: "u-pat", name: "Pat Example" }, { id: "u-quinn", name: "Quinn Harper" }];
    const r = await draft({ to: ["Quinn Harper"], message: "Please add this to your to-do list: confirm the holiday hours" }, { listMeetingPeople: async () => people });
    expect(r).toMatchObject({ status: "draft_not_sent", to: [{ id: "u-quinn", name: "Quinn Harper" }], unclear: [] });
  });
  it("makes no card when the member list cannot be read", async () => {
    const r = await draft({ to: ["Pat"], message: "hi" }, { listMeetingPeople: async () => [] });
    expect(r.status).toBeUndefined();
    expect(r.error).toMatch(/member list/);
  });
  it("has no source pill (it is not a report) and is labelled as a draft", async () => {
    const r = await draft({ to: ["Pat"], message: "hi" });
    expect(r.source).toBeUndefined();
  });
});

describe("draftNote: someone picked from a store team is filed under a meeting they are in", () => {
  const byMeeting: Record<string, { id: string; name: string }[]> = {
    leadership: [{ id: "u-pat", name: "Pat Example" }],
    "stc-dm": [
      { id: "u-pat", name: "Pat Example" },
      { id: "u-dana", name: "Dana Store" },
    ],
  };
  const draft = (input: unknown) =>
    (makeAppTools(loaders({ listMeetingPeople: async (key) => byMeeting[key] ?? [] })).draftNote.execute as (i: unknown, o: unknown) => Promise<any>)(input, { toolCallId: "t", messages: [] });
  it("uses the Leadership L10 when everyone is in it", async () => {
    const r = await draft({ to: ["Pat Example"], message: "hi" });
    expect(r.meeting.key).toBe("leadership");
    expect(r.to).toEqual([{ id: "u-pat", name: "Pat Example" }]);
  });
  it("otherwise the first of the person's meetings that every recipient is in", async () => {
    const r = await draft({ to: ["Dana Store", "Pat Example"], message: "hi" });
    expect(r.meeting.key).toBe("stc-dm");
    expect(r.to.map((p: { id: string }) => p.id)).toEqual(["u-dana", "u-pat"]);
    expect(r.unclear).toEqual([]);
  });
  it("keeps the named meeting when one is given", async () => {
    const r = await draft({ to: ["Dana Store"], message: "hi", meeting: "leadership" });
    expect(r.meeting.key).toBe("leadership");
    expect(r.unclear).toEqual([{ asked: "Dana Store", options: [] }]);
  });
});

describe("getCalendar after a one-off time change (the owner, 27 Nov 2026)", () => {
  it('"what time is the STC DM L10 on Nov 2?" — that date\'s own time, marked as changed for that date only', async () => {
    const view = { from: "2026-11-01", to: "2026-11-07", notes: [], events: [{ id: "hub:meeting:stc-dm:2026-11-02", source: "leadership-hub" as const, kind: "meeting" as const, title: "STC DM L10", date: "2026-11-02", startTime: "11:30", minutes: 90, href: "/meetings/stc-dm", meetingKey: "stc-dm", oneOff: true }] };
    const r = await run(makeAppTools(loaders({ loadCalendar: async () => ({ ok: true, view }) })), "getCalendar", { from: "2026-11-02", to: "2026-11-02" });
    expect(r.data.events).toEqual([expect.objectContaining({ date: "2026-11-02", time: "11:30", title: "STC DM L10", changedForThisDateOnly: true })]);
    expect(r.data.note).toMatch(/for that date only/);
  });
});

describe("getCalendar: a meeting the person does not attend (the owner, 27 Nov 2026: \"B\")", () => {
  it("says it exists and when, marked youAttend false, and the model is told to say nothing more", async () => {
    const view = { from: "2026-11-30", to: "2026-11-30", notes: [], events: [{ id: "hub:meeting:leadership:2026-11-30", source: "leadership-hub" as const, kind: "meeting" as const, title: "Leadership L10", date: "2026-11-30", startTime: "09:00", href: "/meetings/leadership", meetingKey: "leadership", attending: false }] };
    const r = await run(makeAppTools(loaders({ loadCalendar: async () => ({ ok: true, view }) })), "getCalendar", { from: "2026-11-30", to: "2026-11-30" });
    expect(r.data.events).toEqual([expect.objectContaining({ title: "Leadership L10", date: "2026-11-30", time: "09:00", youAttend: false })]);
    expect(r.data.note).toMatch(/youAttend false: .*say only that it exists and when/);
  });
});

describe('getCalendar: US holidays (the owner, 27 Nov 2026: "can you also add holidays in the calendar in all apps pls US holiday")', () => {
  it("lists them with their dates, and the model is told a holiday says nothing about opening hours", async () => {
    const view = {
      from: "2026-11-22",
      to: "2026-11-28",
      notes: [],
      events: [
        { id: "hub:holiday:2026-11-26:thanksgiving", source: "leadership-hub" as const, kind: "holiday" as const, title: "Thanksgiving", date: "2026-11-26", href: "/meetings/calendar" },
        { id: "hub:holiday:2026-11-27:black-friday", source: "leadership-hub" as const, kind: "holiday" as const, title: "Black Friday (observance)", date: "2026-11-27", href: "/meetings/calendar" },
      ],
    };
    const r = await run(makeAppTools(loaders({ loadCalendar: async () => ({ ok: true, view }) })), "getCalendar", { from: "2026-11-22", to: "2026-11-28" });
    expect(r.data.events).toEqual([
      expect.objectContaining({ what: "holiday", title: "Thanksgiving", date: "2026-11-26" }),
      expect.objectContaining({ what: "holiday", title: "Black Friday (observance)", date: "2026-11-27" }),
    ]);
    expect(r.data.note).toMatch(/never state opening hours/);
  });
});

/*
 * Pau, 15 Dec 2026, on AI Training -> Assignments: "add it" (to the Hub), and "make sure this syncs to those who
 * actually submitted". A feature the assistant cannot read is not done: getAiTraining part "assignments" reads the
 * tracker the tab shows, approved and submitted work included, for AI Training editors only. Invented people.
 */
describe("getAiTraining assignments (the Hub's AI assignment tracker)", () => {
  const tracker = {
    people: [
      { id: "p1", name: "Wren", group: "STC", startDate: null, sortOrder: null },
      // Started this month: a missed half would be filled first (Madeline, 29 Dec 2026).
      { id: "p2", name: "Oskar Penhallow", group: "STC", startDate: "2026-12-01", sortOrder: null },
      { id: "p3", name: "Tilda Marsh", group: "Support staff", startDate: "2026-12-01", sortOrder: null },
    ],
    marks: [],
    submissions: [
      { name: "Oskar Penhallow", day: "2026-12-04", status: "approved" as const, app: "Ask Sunny" },
      { name: "Tilda R. Marsh", day: "2026-12-10", status: "pending" as const, app: "Leadership Hub" },
    ],
    unreachable: [],
  };

  it("an editor: who is done, submitted and still due this half reach the model", async () => {
    const tools = makeAppTools(loaders({ loadAiAssignments: async () => ({ ok: true, tracker, today: "2026-12-15" }) }));
    const r = await run(tools, "getAiTraining", { part: "assignments" });
    expect(r.href).toBe("/ai-training?tab=assignments");
    const text = String(r.data.tracker);
    expect(text).toContain("Done this half: Oskar Penhallow.");
    expect(text).toContain("Submitted this half, waiting for approval: Tilda Marsh.");
    expect(text).toContain("Still due this half: Wren.");
  });

  // Pau, 28 Dec 2026: "should be done (late)".
  it("an editor: who sent work late reaches the model", async () => {
    const late = { ...tracker, submissions: [{ name: "Wren", day: "2026-12-16", status: "approved" as const, app: "Leadership Hub", period: { month: "2026-12", half: 0 as const } }] };
    const tools = makeAppTools(loaders({ loadAiAssignments: async () => ({ ok: true, tracker: late, today: "2026-12-28" }) }));
    const r = await run(tools, "getAiTraining", { part: "assignments" });
    expect(String(r.data.tracker)).toMatch(/- Wren \(STC\): 1 done, .*1 late, .*Dec 1–15, 2026: Done, late \(sent Dec 16, 2026\)/);
  });

  it("anyone else is told it is for editors, with nothing from it", async () => {
    const tools = makeAppTools(loaders({ loadAiAssignments: async () => ({ ok: false, reason: "forbidden" }) }));
    const r = await run(tools, "getAiTraining", { part: "assignments" });
    expect(JSON.stringify(r.data)).not.toMatch(/Wren|Oskar|Tilda/);
    expect(r.data.error).toMatch(/AI Training editors only/);
  });
});
