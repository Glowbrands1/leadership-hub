import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CalendarEvent } from "@/lib/calendar/types";
import type { MeetingDetails } from "@/lib/calendar/schedules";
import { CalendarView, PEEK_DELAY_MS, cellSummary, clockLabel, dayLabel, monthLabel, placePopover } from "./CalendarView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("./actions", () => ({ saveReminderAction: vi.fn(), deleteReminderAction: vi.fn(), saveScheduleAction: vi.fn(), saveOccurrenceAction: vi.fn() }));

const followUp = (n: number, date = "2026-11-30"): CalendarEvent => ({ id: `f${n}`, source: "ask-sunny", kind: "form-follow-up", title: `Follow up: Example form ${n}`, date, href: `https://sunny.example.test/forms/${n}` });
const EVENTS: CalendarEvent[] = [
  { id: "m1", source: "leadership-hub", kind: "meeting", title: "Leadership L10", date: "2026-11-30", startTime: "09:00", minutes: 90, href: "/meetings/leadership" },
  { ...followUp(1), status: "overdue", location: "Example Salon" },
  followUp(2),
  followUp(3),
  { id: "a1", source: "ask-sunny", kind: "hr-approval", title: "Approve: Example form", date: "2026-11-30", href: "https://sunny.example.test/forms/9" },
  { id: "m2", source: "leadership-hub", kind: "meeting", title: "STC DM L10", date: "2026-12-01", href: "/meetings/stc-dm" },
];
const view = (events = EVENTS, notes: string[] = []) => ({ from: "2026-11-01", to: "2026-12-12", events, notes });

describe("CalendarView (month)", () => {
  it("shows the month with Today, a note per failed source and filter chips with counts", () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view(EVENTS, ["Couldn't load Ask Bubbles' forms and reminders just now. Showing everything else. Refresh to try again."])} />);
    expect(screen.getByRole("heading", { name: "November 2026" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/Couldn't load Ask Bubbles/);
    expect(screen.getByRole("link", { name: "Previous month" }).getAttribute("href")).toBe("?month=2026-10");
    expect(screen.getByRole("link", { name: "Next month" }).getAttribute("href")).toBe("?month=2026-12");
    const chips = within(screen.getByRole("group", { name: "Show event types" }));
    // Counts are for this month only (the Dec 1 meeting is outside it).
    expect(chips.getByRole("button", { name: /Meetings/ }).textContent).toMatch(/1$/);
    expect(chips.getByRole("button", { name: /Form follow-ups/ }).textContent).toMatch(/3$/);
  });

  it("keeps a busy day readable: two events written out, the rest counted per type", () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} />);
    const cell = screen.getByRole("button", { name: "Monday, Nov 30: 5 events" });
    expect(within(cell).getByText(/Leadership L10/)).toBeTruthy();
    expect(within(cell).getByText("+2 follow-ups")).toBeTruthy();
    expect(within(cell).getByText("+1 approval")).toBeTruthy();
  });

  it("opens today in full, and another day when picked, with links, times, apps and overdue badges", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} />);
    const today = within(screen.getByRole("region", { name: "Monday, Nov 30" }));
    expect(today.getByText("9:00 AM CT · 90 min")).toBeTruthy();
    expect(today.getByRole("link", { name: "Follow up: Example form 1" }).getAttribute("href")).toBe("https://sunny.example.test/forms/1");
    expect(today.getByText("Overdue")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Tuesday, Dec 1: 1 event" }));
    const dec1 = within(screen.getByRole("region", { name: "Tuesday, Dec 1" }));
    expect(dec1.getByText("Time not set")).toBeTruthy();
    expect(dec1.getByRole("link", { name: "STC DM L10" }).getAttribute("href")).toBe("/meetings/stc-dm");
  });

  it("a filter chip hides that type everywhere", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} />);
    await userEvent.click(screen.getByRole("button", { name: /Form follow-ups/ }));
    expect(screen.getByRole("button", { name: /Form follow-ups/ }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "Monday, Nov 30: 2 events" })).toBeTruthy();
    expect(screen.queryAllByRole("link", { name: /Follow up/ })).toEqual([]);
  });

  it("+ New event saves a reminder (Only me by default) as the person", async () => {
    const save = vi.fn(async () => ({ ok: true as const, id: "x", already: false }));
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} save={save} remove={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "+ New event" }));
    await userEvent.type(screen.getByLabelText("Title"), "Order lamps");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ title: "Order lamps", date: "2026-11-30", time: null, visibility: "only_me" }));
  });

  it("only the owner's reminders have Delete; a teammate's says who made it", async () => {
    const remove = vi.fn(async () => ({ ok: true }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const events: CalendarEvent[] = [
      { id: "hub:reminder:a", source: "leadership-hub", kind: "reminder", title: "Order lamps", date: "2026-11-30", href: "/meetings/calendar", visibility: "only_me", mine: true, reminderId: "11111111-1111-1111-1111-111111111111" },
      { id: "hub:reminder:b", source: "leadership-hub", kind: "reminder", title: "Prep huddle", date: "2026-11-30", href: "/meetings/calendar", visibility: "my_team", mine: false, by: "Sam Sample", reminderId: "22222222-2222-2222-2222-222222222222" },
    ];
    render(<CalendarView month="2026-11" today="2026-11-30" view={view(events)} save={vi.fn()} remove={remove} />);
    const today = within(screen.getByRole("region", { name: "Monday, Nov 30" }));
    expect(today.getByText(/from Sam Sample/)).toBeTruthy();
    expect(today.queryByRole("button", { name: "Delete reminder Prep huddle" })).toBeNull();
    await userEvent.click(today.getByRole("button", { name: "Delete reminder Order lamps" }));
    expect(remove).toHaveBeenCalledWith("11111111-1111-1111-1111-111111111111");
  });

  it("formats times, days and months, and summarises cells", () => {
    expect(clockLabel("00:05")).toBe("12:05 AM");
    expect(clockLabel("13:30")).toBe("1:30 PM");
    expect(dayLabel("2026-12-01")).toBe("Tuesday, Dec 1");
    expect(monthLabel("2027-01")).toBe("January 2027");
    expect(cellSummary(EVENTS.slice(0, 2)).more).toEqual([]);
  });
});

/**
 * The owner, 27 Nov 2026, on a busy day that read "+1 meeting · +1 follow-up · +1 approval": "when i click can i have a
 * small pop up or if i hover pls all apps". A day's events open in a small pop-up beside it. Invented people only.
 */
describe('CalendarView: a day\'s pop-up ("when i click can i have a small pop up or if i hover")', () => {
  const MEETINGS: MeetingDetails[] = [{ key: "leadership", name: "Leadership L10", team: null, weekday: 1, startTime: "09:00", minutes: 90, leader: "Pat Example", attendees: ["Pat Example"], href: "/meetings/leadership" }];
  const popup = () => screen.getByRole("dialog", { name: "Monday, Nov 30: everything on this day" });

  it("clicking a busy day lists everything on it, including what the cell only counts (+2 follow-ups, +1 approval)", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Monday, Nov 30: 5 events" }));
    expect(within(popup()).getAllByRole("listitem")).toHaveLength(5);
    expect(within(popup()).getByRole("link", { name: "Follow up: Example form 3" }).getAttribute("href")).toBe("https://sunny.example.test/forms/3");
    expect(within(popup()).getByRole("link", { name: "Approve: Example form" })).toBeTruthy();
    expect(within(popup()).getByText("9:00 AM CT · 90 min")).toBeTruthy();
    expect(within(popup()).getByText("Overdue")).toBeTruthy();
  });

  it("stays open until ✕, Escape, a click elsewhere or a second click on the day", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} />);
    const cell = screen.getByRole("button", { name: "Monday, Nov 30: 5 events" });
    await userEvent.click(cell);
    await userEvent.click(within(popup()).getByRole("button", { name: "Close day pop-up" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(cell);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(cell);
    await userEvent.click(screen.getByRole("heading", { name: "November 2026" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(cell);
    await userEvent.click(cell);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("hovering a day shows it after a moment and hides it when the pointer leaves; an empty day shows none", async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={view()} />);
    await userEvent.hover(screen.getByRole("button", { name: "Monday, Nov 30: 5 events" }));
    expect(await screen.findByRole("dialog", { name: "Monday, Nov 30: everything on this day" }, { timeout: PEEK_DELAY_MS * 4 })).toBeTruthy();
    await userEvent.unhover(screen.getByRole("button", { name: "Monday, Nov 30: 5 events" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.hover(screen.getByRole("button", { name: "Sunday, Nov 29: 0 events" }));
    await new Promise((r) => setTimeout(r, PEEK_DELAY_MS * 2));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a meeting in the pop-up opens its details and the pop-up closes", async () => {
    const withKey = EVENTS.map((e) => (e.id === "m1" ? { ...e, meetingKey: "leadership" } : e));
    render(<CalendarView month="2026-11" today="2026-11-30" view={view(withKey)} meetings={MEETINGS} />);
    await userEvent.click(screen.getByRole("button", { name: "Monday, Nov 30: 5 events" }));
    await userEvent.click(within(popup()).getByRole("button", { name: "Leadership L10: details" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("region", { name: "Leadership L10 details" })).toBeTruthy();
  });

  it("sits under the day, flips above it near the bottom, and never leaves the window", () => {
    const win = { width: 1000, height: 800 };
    const size = { width: 300, height: 200 };
    expect(placePopover({ top: 100, bottom: 200, left: 50, right: 190 }, size, win)).toEqual({ top: 204, left: 50 });
    expect(placePopover({ top: 600, bottom: 700, left: 50, right: 190 }, size, win)).toEqual({ top: 396, left: 50 });
    expect(placePopover({ top: 100, bottom: 200, left: 850, right: 990 }, size, win)).toEqual({ top: 204, left: 690 });
    expect(placePopover({ top: 10, bottom: 700, left: 50, right: 190 }, size, win)).toEqual({ top: 592, left: 50 });
  });
});
