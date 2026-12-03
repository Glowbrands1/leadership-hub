// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { verifyPartnerRequest } from "@/lib/partner/signature";
import { meetingEvents, meetingVisibility, scopeMeetingEvents } from "./meetings";
import { failureNote, mergeSources, safeHref } from "./merge";
import { addDays, defaultRange, mondayOf, validRange } from "./range";
import { CACHE_MS, HUB_PARTNER_ID, clearRemoteCache, fetchRemoteEvents, remoteConfigs, type RemoteConfig } from "./remote";
import type { CalendarEvent } from "./types";

const ROWS = [
  { key: "stc-dm", name: "STC DM L10", team: "STC District Managers", date: "2026-12-01", start_time: null, minutes: 90, tz: "America/Chicago" },
  { key: "leadership", name: "Leadership L10", team: "Executive Team", date: "2026-11-30", start_time: "09:00", minutes: 90, tz: "America/Chicago" },
];

const ev = (over: Partial<CalendarEvent> & Pick<CalendarEvent, "id" | "source">): CalendarEvent => ({ kind: "form-follow-up", title: "Follow up: Example form", date: "2026-12-02", href: "https://sunny.example.test/forms/1", ...over });

describe("calendar ranges", () => {
  it("starts on this week's Monday and covers whole weeks", () => {
    expect(mondayOf("2026-11-26")).toBe("2026-11-23");
    expect(mondayOf("2026-11-23")).toBe("2026-11-23");
    expect(mondayOf("2026-11-29")).toBe("2026-11-23");
    expect(defaultRange("2026-11-26", 4)).toEqual({ from: "2026-11-23", to: "2026-12-20" });
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("accepts only real dates, in order, at most 62 days apart", () => {
    expect(validRange("2026-11-30", "2026-11-30")).toBe(true);
    expect(validRange("2026-11-01", "2027-01-02")).toBe(true);
    expect(validRange("2026-11-01", "2027-01-03")).toBe(false);
    expect(validRange("2026-12-02", "2026-12-01")).toBe(false);
    expect(validRange("2026-02-30", "2026-03-01")).toBe(false);
    expect(validRange("tomorrow", "2026-03-01")).toBe(false);
  });
});

describe("meeting events", () => {
  it("maps the database rows to events linking to the meeting, without a time when none is set", () => {
    const [stc, lead] = meetingEvents(ROWS);
    expect(stc).toEqual({ id: "hub:meeting:stc-dm:2026-12-01", source: "leadership-hub", kind: "meeting", title: "STC DM L10", date: "2026-12-01", minutes: 90, status: "upcoming", href: "/meetings/stc-dm", meetingKey: "stc-dm" });
    expect(lead.startTime).toBe("09:00");
  });
  it("drops malformed rows and anything that is not a list", () => {
    expect(meetingEvents([{ key: "Bad Key", name: "x", date: "2026-12-01" }, { key: "ok", name: "", date: "2026-12-01" }])).toEqual([]);
    expect(meetingEvents(null)).toEqual([]);
    expect(meetingEvents({})).toEqual([]);
  });
  it("shows a salon-only person no L10s, a Maintenance salon viewer only Maintenance, and leadership every name", () => {
    const rows = [
      { key: "leadership", name: "Leadership L10", date: "2026-11-30", start_time: "09:00", minutes: 90, attending: false },
      { key: "maintenance", name: "Maintenance L10", date: "2026-12-02", start_time: "10:00", minutes: 60, attending: true },
      { key: "stc-dm", name: "STC DM L10", date: "2026-11-30", start_time: "09:00", minutes: 90, attending: false },
      { key: "bcs-dm", name: "BCS DM L10", date: "2026-12-01", start_time: "09:00", minutes: 90, attending: false },
    ];
    const events = [...meetingEvents(rows), ev({ id: "hub:holiday:2026-12-25:christmas", source: "leadership-hub", kind: "holiday", title: "Christmas Day", date: "2026-12-25", href: "/meetings/calendar" })];
    expect(meetingVisibility(["salon_viewer"])).toBe("none");
    expect(meetingVisibility(["salon_viewer", "meeting_maintenance"])).toBe("maintenance");
    expect(meetingVisibility(["hub_admin"])).toBe("all");
    expect(meetingVisibility(["meeting_leadership", "salon_viewer"])).toBe("all");
    expect(meetingVisibility("error")).toBe("none");
    expect(scopeMeetingEvents(events, "none").map((e) => e.title)).toEqual(["Christmas Day"]);
    expect(scopeMeetingEvents(events, "maintenance").map((e) => e.meetingKey ?? e.title)).toEqual(["maintenance", "Christmas Day"]);
    expect(scopeMeetingEvents(events, "all").filter((e) => e.kind === "meeting").map((e) => e.meetingKey)).toEqual(["leadership", "maintenance", "stc-dm", "bcs-dm"]);
  });
});

describe("merging sources", () => {
  it("sorts by day then time (timed first), and one failed source leaves the rest with a note", () => {
    const view = mergeSources("2026-11-30", "2026-12-06", [
      { source: "leadership-hub", state: "ok", events: meetingEvents(ROWS) },
      { source: "ask-sunny", state: "ok", events: [ev({ id: "sunny:follow-up:1", source: "ask-sunny", date: "2026-11-30" })] },
      { source: "ask-bubbles", state: "failed" },
    ]);
    expect(view.events.map((e) => e.id)).toEqual(["hub:meeting:leadership:2026-11-30", "sunny:follow-up:1", "hub:meeting:stc-dm:2026-12-01"]);
    expect(view.notes).toEqual([failureNote("ask-bubbles")]);
    expect(view.notes[0]).toMatch(/Couldn't load Ask Bubbles' forms and reminders just now\. Showing everything else\./);
  });
  it("leaves an unconfigured source out without a note", () => {
    expect(mergeSources("2026-11-30", "2026-12-06", [{ source: "ask-sunny", state: "off" }]).notes).toEqual([]);
  });
  it("drops events outside the range, under another app's name, of an unknown kind (time off), duplicates and unsafe links", () => {
    const view = mergeSources("2026-11-30", "2026-12-06", [
      {
        source: "ask-sunny",
        state: "ok",
        events: [
          ev({ id: "a", source: "ask-sunny" }),
          ev({ id: "a", source: "ask-sunny" }),
          ev({ id: "late", source: "ask-sunny", date: "2026-12-07" }),
          ev({ id: "bubbles-in-sunny", source: "ask-bubbles" }),
          { ...ev({ id: "pto", source: "ask-sunny" }), kind: "time-off" } as unknown as CalendarEvent,
          ev({ id: "js", source: "ask-sunny", href: "javascript:alert(1)" }),
          ev({ id: "proto", source: "ask-sunny", href: "//evil.example" }),
          ev({ id: "relative", source: "ask-sunny", href: "/forms/1" }),
        ],
      },
    ]);
    expect(view.events.map((e) => e.id)).toEqual(["a"]);
  });
  it("allows only app paths and https links", () => {
    expect(safeHref("/meetings/stc-dm")).toBe(true);
    expect(safeHref("https://sunny.example.test/forms/1")).toBe(true);
    expect(safeHref("http://sunny.example.test")).toBe(false);
    expect(safeHref("data:text/html,x")).toBe(false);
  });
});

describe("remote sources (Ask Sunny / Ask Bubbles)", () => {
  const SECRET = "s".repeat(40);
  const config: RemoteConfig = { source: "ask-sunny", baseUrl: "https://sunny.example.test", secret: SECRET };
  const range = { from: "2026-11-30", to: "2026-12-06" };
  let clock = Date.parse("2026-11-26T18:00:00Z");
  const now = () => clock;
  beforeEach(() => clearRemoteCache());

  it("is configured only with an https URL and a long enough secret", () => {
    const { configs, off } = remoteConfigs({ NEXT_PUBLIC_ASK_SUNNY_URL: "https://sunny.example.test/app", HUB_PARTNER_SECRET_ASK_SUNNY: SECRET, ASK_BUBBLES_URL: "http://bubbles.example.test", HUB_PARTNER_SECRET_ASK_BUBBLES: SECRET });
    expect(configs).toEqual([{ source: "ask-sunny", baseUrl: "https://sunny.example.test", secret: SECRET }]);
    expect(off).toEqual(["ask-bubbles"]);
    expect(remoteConfigs({ ASK_SUNNY_URL: "https://sunny.example.test", HUB_PARTNER_SECRET_ASK_SUNNY: "short" }).configs).toEqual([]);
  });

  it("signs as leadership-hub over the exact body, which carries the email, a nonce and the range", async () => {
    let seen: { url: string; headers: Record<string, string>; body: string } | null = null;
    const r = await fetchRemoteEvents(config, { email: " Pat@Example.test " }, range, {
      now,
      nonce: () => "n".repeat(24),
      fetcher: async (url, init) => {
        seen = { url, headers: init.headers, body: init.body };
        return { status: 200, json: async () => ({ ok: true, events: [ev({ id: "x", source: "ask-sunny" })] }) };
      },
    });
    expect(r.state).toBe("ok");
    expect(seen!.url).toBe("https://sunny.example.test/api/partner/calendar");
    expect(JSON.parse(seen!.body)).toEqual({ email: "Pat@Example.test", nonce: "n".repeat(24), from: range.from, to: range.to });
    expect(seen!.headers["x-hub-partner-id"]).toBe(HUB_PARTNER_ID);
    const ok = verifyPartnerRequest({ secret: SECRET, partnerId: HUB_PARTNER_ID, timestamp: seen!.headers["x-hub-partner-timestamp"], signature: seen!.headers["x-hub-partner-signature"], body: seen!.body, now: clock });
    expect(ok).toBe(true);
    // The same signature never passes as the Ask app's own partner id.
    expect(verifyPartnerRequest({ secret: SECRET, partnerId: "ask-sunny", timestamp: seen!.headers["x-hub-partner-timestamp"], signature: seen!.headers["x-hub-partner-signature"], body: seen!.body, now: clock })).toBe(false);
  });

  it("treats a 404 as nothing for this person, other answers and errors as a failure", async () => {
    expect(await fetchRemoteEvents(config, { email: "a@example.test" }, range, { now, fetcher: async () => ({ status: 404, json: async () => ({}) }) })).toEqual({ source: "ask-sunny", state: "ok", events: [] });
    expect((await fetchRemoteEvents(config, { email: "b@example.test" }, range, { now, fetcher: async () => ({ status: 503, json: async () => ({}) }) })).state).toBe("failed");
    expect((await fetchRemoteEvents(config, { email: "c@example.test" }, range, { now, fetcher: async () => ({ status: 200, json: async () => ({ ok: false }) }) })).state).toBe("failed");
    expect((await fetchRemoteEvents(config, { email: "d@example.test" }, range, { now, fetcher: async () => Promise.reject(new Error("down")) })).state).toBe("failed");
  });

  it("caches a good answer for a minute per person, never a failure, never across people", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      return { status: 200, json: async () => ({ ok: true, events: [] }) };
    };
    await fetchRemoteEvents(config, { email: "pat@example.test" }, range, { now, fetcher });
    await fetchRemoteEvents(config, { email: "PAT@example.test" }, range, { now, fetcher });
    expect(calls).toBe(1);
    await fetchRemoteEvents(config, { email: "lee@example.test" }, range, { now, fetcher });
    expect(calls).toBe(2);
    clock += CACHE_MS;
    await fetchRemoteEvents(config, { email: "pat@example.test" }, range, { now, fetcher });
    expect(calls).toBe(3);
    let failing = 0;
    const down = async () => {
      failing++;
      return { status: 503, json: async () => ({}) };
    };
    await fetchRemoteEvents(config, { email: "sam@example.test" }, range, { now, fetcher: down });
    await fetchRemoteEvents(config, { email: "sam@example.test" }, range, { now, fetcher: down });
    expect(failing).toBe(2);
  });
});

describe("month grid", () => {
  it("is six weeks from the Sunday on or before the 1st, inside the 62-day limit", async () => {
    const { monthGrid, shiftMonth, isMonth } = await import("./range");
    const g = monthGrid("2026-11");
    expect(g.from).toBe("2026-11-01");
    expect(g.to).toBe("2026-12-12");
    expect(g.days).toHaveLength(42);
    expect(monthGrid("2026-12").from).toBe("2026-11-29");
    expect(validRange(g.from, g.to)).toBe(true);
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-11")).toBe(true);
  });
});

describe("fixture meetings", () => {
  it("follow each cadence's weekday, with only the Leadership L10 timed", async () => {
    const { fixtureMeetingRows } = await import("./meetings");
    const rows = fixtureMeetingRows(
      [
        { key: "leadership", name: "Leadership L10", cadence: "Mondays · 90 min" },
        { key: "stc-dm", name: "STC DM L10", cadence: "Tuesdays · 90 min" },
        { key: "stc-sd-one", name: "SD L10", cadence: "Weekly · 60 min" },
      ],
      "2026-11-30",
      "2026-12-06",
    );
    expect(rows).toEqual([
      { key: "leadership", name: "Leadership L10", date: "2026-11-30", start_time: "09:00", minutes: 90 },
      { key: "stc-dm", name: "STC DM L10", date: "2026-12-01", start_time: null, minutes: 90 },
    ]);
  });
});
