import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MeetingDetails } from "@/lib/calendar/schedules";
import type { CalendarEvent } from "@/lib/calendar/types";
import { CalendarView } from "./CalendarView";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("./actions", () => ({ saveReminderAction: vi.fn(), deleteReminderAction: vi.fn(), saveScheduleAction: vi.fn(), saveOccurrenceAction: vi.fn() }));

/** Invented people only (the repository is public). */
const MEETINGS: MeetingDetails[] = [
  { key: "bcs-dm", name: "BCS DM L10", team: "BCS District Managers", weekday: 2, startTime: "10:00", minutes: 90, leader: "Pat Example", attendees: ["Pat Example", "Sam Sample"], href: "/meetings/bcs-dm" },
  { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: null, startTime: null, minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo"], href: "/meetings/stc-sd-one" },
];
const EVENT: CalendarEvent = { id: "m1", source: "leadership-hub", kind: "meeting", title: "BCS DM L10", date: "2026-12-01", startTime: "10:00", minutes: 90, href: "/meetings/bcs-dm", meetingKey: "bcs-dm" };
const view = { from: "2026-11-29", to: "2027-01-09", events: [EVENT], notes: [] };

// 1 Dec 2026 (every 2 weeks, 20261226120000), on purpose: the first choice is now "The regular schedule" (its Repeats
// says every week or every 2 weeks), the Day is found by its label (there are two dropdowns), and a regular-schedule
// save says everyWeeks 1 and no first date.
describe("meeting panel on the Calendar", () => {
  it("opens from a meeting with its day, time, length, leader and attendees, and links to the L10", async () => {
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} />);
    await userEvent.click(screen.getAllByRole("button", { name: "BCS DM L10: details" })[0]);
    const panel = screen.getByRole("region", { name: "BCS DM L10 details" });
    expect(panel.textContent).toMatch(/Tuesdays at 10:00 AM CT · 90 min/);
    expect(panel.textContent).toMatch(/10:00 AM Central/);
    expect(panel.textContent).toMatch(/Leads itPat Example/);
    expect(within(panel).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Pat Example", "Sam Sample"]);
    expect(within(panel).getByRole("link", { name: "Open the L10" }).getAttribute("href")).toBe("/meetings/bcs-dm");
    // Not a hub admin: read only.
    expect(within(panel).queryByRole("button", { name: /day and time/ })).toBeNull();
  });

  it('lists the L10s with no day set, and each opens its panel saying "Time not set"', async () => {
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} />);
    const list = screen.getByRole("region", { name: "No day set" });
    expect(list.textContent).toMatch(/Example SD L10/);
    expect(list.textContent).toMatch(/1 attendee/);
    await userEvent.click(within(list).getByRole("button", { name: "Example SD L10: details" }));
    const panel = screen.getByRole("region", { name: "Example SD L10 details" });
    expect(panel.textContent).toMatch(/No day set/);
    expect(panel.textContent).toMatch(/Time not set/);
  });

  it("a hub admin sets the day, time and length, and the calendar reloads", async () => {
    const saveSchedule = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} canEditSchedules saveSchedule={saveSchedule} />);
    await userEvent.click(within(screen.getByRole("region", { name: "No day set" })).getByRole("button", { name: "Example SD L10: details" }));
    await userEvent.click(screen.getByRole("button", { name: "Add day and time" }));
    const form = screen.getByRole("form", { name: "Set Example SD L10 day and time" });
    await userEvent.selectOptions(within(form).getByLabelText("Day"), "Thursday");
    const time = form.querySelector('input[type="time"]') as HTMLInputElement;
    await userEvent.type(time, "14:00");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-sd-one", weekday: 4, time: "14:00", minutes: 60, everyWeeks: 1, firstDate: null });
    expect(refresh).toHaveBeenCalled();
  });

  it("says why a save was refused", async () => {
    const saveSchedule = vi.fn(async () => ({ ok: false as const, reason: "forbidden" as const }));
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} canEditSchedules saveSchedule={saveSchedule} />);
    await userEvent.click(screen.getAllByRole("button", { name: "BCS DM L10: details" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Edit time" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    // Since 20261217120000 a meeting's attendees may change its time too, so the refusal names them (changed on purpose).
    expect(screen.getByRole("alert").textContent).toMatch(/Only this meeting's attendees and admins/);
  });
});

/*
 * The owner, 27 Nov 2026, on a day panel showing "Time not set · STC DM L10": "ability to edit times pls and make it
 * recurring or just for that specific time and get people notified for time changes if they are attendee for ALL apps".
 * Click the time to edit it; choose "Every week" or "Only this date". Who may, and who is told, is the database's
 * (l10_meeting_time_edits_test.sql).
 */
describe("edit a meeting's time, every week or only this date (the owner, 27 Nov 2026)", () => {
  it('clicking the time on a day opens the editor; "Only this date" saves that date only', async () => {
    const saveSchedule = vi.fn();
    const saveOccurrence = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={saveOccurrence} />);
    await userEvent.click(screen.getAllByRole("button", { name: /BCS DM L10 on 2026-12-01: edit time/ })[0]);
    const form = screen.getByRole("form", { name: "Set BCS DM L10 day and time" });
    await userEvent.click(within(form).getByRole("radio", { name: "Only this date (Tue, Dec 1)" }));
    const time = form.querySelector('input[type="time"]') as HTMLInputElement;
    await userEvent.clear(time);
    await userEvent.type(time, "11:30");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveOccurrence).toHaveBeenCalledWith({ key: "bcs-dm", date: "2026-12-01", time: "11:30", minutes: 90, cancelled: false });
    expect(saveSchedule).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it('"Every week" changes the weekly schedule; one date can be cancelled', async () => {
    const saveSchedule = vi.fn(async () => ({ ok: true as const }));
    const saveOccurrence = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={saveOccurrence} />);
    await userEvent.click(screen.getAllByRole("button", { name: /BCS DM L10 on 2026-12-01: edit time/ })[0]);
    let form = screen.getByRole("form", { name: "Set BCS DM L10 day and time" });
    expect(within(form).getByRole("radio", { name: "The regular schedule" })).toHaveProperty("checked", true);
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "bcs-dm", weekday: 2, time: "10:00", minutes: 90, everyWeeks: 1, firstDate: null });

    await userEvent.click(screen.getAllByRole("button", { name: /BCS DM L10 on 2026-12-01: edit time/ })[0]);
    form = screen.getByRole("form", { name: "Set BCS DM L10 day and time" });
    await userEvent.click(within(form).getByRole("radio", { name: "Only this date (Tue, Dec 1)" }));
    await userEvent.click(within(form).getByRole("checkbox", { name: "Cancel the meeting on Tue, Dec 1" }));
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveOccurrence).toHaveBeenCalledWith({ key: "bcs-dm", date: "2026-12-01", time: null, minutes: null, cancelled: true });
  });

  it("a date changed on its own says so on the day", () => {
    const oneOff = { ...view, events: [{ ...EVENT, startTime: "11:30", oneOff: true }] };
    render(<CalendarView month="2026-12" today="2026-12-01" view={oneOff} meetings={MEETINGS} canEditSchedules />);
    expect(screen.getAllByRole("button", { name: /edit time \(11:30 AM CT · 90 min\)/ })[0]!.textContent).toMatch(/this date/);
  });
});

/*
 * The owner, 27 Nov 2026, choosing "B": someone who does not attend a meeting sees it on the calendar by its name and day
 * (and time, if set) only; opening it says only "You are not an attendee of this meeting" — no attendees, no leader, no
 * edit controls, no link into its content.
 */
describe("a meeting the person does not attend (the owner, 27 Nov 2026: \"B\")", () => {
  const LEAD: CalendarEvent = { id: "hub:meeting:leadership:2026-11-30", source: "leadership-hub", kind: "meeting", title: "Leadership L10", date: "2026-11-30", startTime: "09:00", minutes: 90, href: "/meetings/leadership", meetingKey: "leadership", attending: false };
  it('shows on the day by name and time; opening it says only "You are not an attendee of this meeting"', async () => {
    render(<CalendarView month="2026-11" today="2026-11-30" view={{ ...view, events: [LEAD] }} meetings={MEETINGS} canEditSchedules />);
    expect(screen.getAllByRole("button", { name: "Leadership L10: details" }).length).toBeGreaterThan(0);
    // No time editor for a meeting the person does not attend.
    expect(screen.queryByRole("button", { name: /Leadership L10 on 2026-11-30: edit time/ })).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: "Leadership L10: details" })[0]);
    const alert = screen.getByRole("alert", { name: "Not an attendee" });
    expect(alert.textContent).toMatch(/^You are not an attendee of this meeting/);
    expect(screen.queryByRole("region", { name: /details/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Open the L10" })).toBeNull();
  });
});

/*
 * The owner, 27 Nov 2026, on a meeting panel showing "Time not set": "need an edit here for the time not have to go inside
 * the actual app pls so its easier and it just updates to alll" — "in the apps etc leadership etc", "to all that has this
 * event". The edit sits on the panel's Time row, as in Ask Sunny and Ask Bubbles. Saving reloads this calendar; everyone
 * else who has the meeting sees the new time on their next load (every app reads it from here) and is told
 * (l10_meeting_time_edits_test.sql, l10_meeting_members_test.sql).
 */
describe('edit the time on the panel\'s Time row (the owner, 27 Nov 2026: "need an edit here for the time")', () => {
  it('"Time not set" has its edit right there; "Every week" saves and the calendar reloads', async () => {
    refresh.mockClear();
    const noTime: MeetingDetails[] = [{ ...MEETINGS[0]!, startTime: null }];
    const saveSchedule = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={noTime} canEditSchedules saveSchedule={saveSchedule} />);
    await userEvent.click(screen.getAllByRole("button", { name: "BCS DM L10: details" })[0]);
    const panel = screen.getByRole("region", { name: "BCS DM L10 details" });
    const timeRow = within(panel).getByText("Time not set").closest("dd") as HTMLElement;
    await userEvent.click(within(timeRow).getByRole("button", { name: "Edit time" }));
    const form = screen.getByRole("form", { name: "Set BCS DM L10 day and time" });
    await userEvent.type(form.querySelector('input[type="time"]') as HTMLInputElement, "10:00");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "bcs-dm", weekday: 2, time: "10:00", minutes: 90, everyWeeks: 1, firstDate: null });
    expect(refresh).toHaveBeenCalled();
  });
});

/* The owner, 27 Nov 2026: "can you also add holidays in the calendar in all apps pls US holiday". */
describe("US holidays on the Calendar", () => {
  it("shows them all day with their own Holidays chip; an entry is its name only", async () => {
    const XMAS: CalendarEvent = { id: "hub:holiday:2026-12-25:christmas-day", source: "leadership-hub", kind: "holiday", title: "Christmas Day", date: "2026-12-25", href: "/meetings/calendar" };
    render(<CalendarView month="2026-12" today="2026-12-25" view={{ ...view, events: [XMAS] }} meetings={[]} />);
    const chip = screen.getByRole("button", { name: /Holidays/ });
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByText("Christmas Day").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Christmas Day" })).toBeNull();
    await userEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
  });
});

/*
 * The owner, 27 Nov 2026, on the SD L10s with no day set: "they should be able to edit and set time when they click on
 * that, either for a specific day or for all recurring". The database side is l10_one_off_any_date_test.sql.
 */
describe('a meeting with no day: "either for a specific day or for all recurring" (the owner, 27 Nov 2026)', () => {
  it('"Only one date": pick the date and time; it saves that date only', async () => {
    const saveSchedule = vi.fn();
    const saveOccurrence = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={saveOccurrence} />);
    await userEvent.click(within(screen.getByRole("region", { name: "No day set" })).getByRole("button", { name: "Example SD L10: details" }));
    await userEvent.click(screen.getByRole("button", { name: "Add day and time" }));
    const form = screen.getByRole("form", { name: "Set Example SD L10 day and time" });
    expect(within(form).getByRole("radio", { name: "The regular schedule" })).toHaveProperty("checked", true);
    await userEvent.click(within(form).getByRole("radio", { name: "Only one date" }));
    await userEvent.type(within(form).getByLabelText("Date"), "2026-12-03");
    await userEvent.type(form.querySelector('input[type="time"]') as HTMLInputElement, "14:00");
    // Not a date it usually falls on (it has none), so there is nothing to cancel.
    expect(within(form).queryByRole("checkbox")).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveOccurrence).toHaveBeenCalledWith({ key: "stc-sd-one", date: "2026-12-03", time: "14:00", minutes: 60, cancelled: false });
    expect(saveSchedule).not.toHaveBeenCalled();
  });

  it('"Every week": pick the weekday and time, as before', async () => {
    const saveSchedule = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={vi.fn()} />);
    await userEvent.click(within(screen.getByRole("region", { name: "No day set" })).getByRole("button", { name: "Example SD L10: details" }));
    await userEvent.click(screen.getByRole("button", { name: "Add day and time" }));
    const form = screen.getByRole("form", { name: "Set Example SD L10 day and time" });
    await userEvent.selectOptions(within(form).getByLabelText("Day"), "Thursday");
    await userEvent.type(form.querySelector('input[type="time"]') as HTMLInputElement, "15:00");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-sd-one", weekday: 4, time: "15:00", minutes: 60, everyWeeks: 1, firstDate: null });
  });

  it('"Only one date" needs a date and a time', async () => {
    const saveOccurrence = vi.fn();
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} canEditSchedules saveSchedule={vi.fn()} saveOccurrence={saveOccurrence} />);
    await userEvent.click(within(screen.getByRole("region", { name: "No day set" })).getByRole("button", { name: "Example SD L10: details" }));
    await userEvent.click(screen.getByRole("button", { name: "Add day and time" }));
    const form = screen.getByRole("form", { name: "Set Example SD L10 day and time" });
    await userEvent.click(within(form).getByRole("radio", { name: "Only one date" }));
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("Pick the date.");
    expect(saveOccurrence).not.toHaveBeenCalled();
  });
});
