import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MeetingDetails } from "@/lib/calendar/schedules";
import type { CalendarEvent } from "@/lib/calendar/types";
import { CalendarView } from "./CalendarView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("./actions", () => ({ saveReminderAction: vi.fn(), deleteReminderAction: vi.fn(), saveScheduleAction: vi.fn(), saveOccurrenceAction: vi.fn() }));

/**
 * A district manager, 1 Dec 2026: "I tried to get on Ask Sunny and change the time and date of my meetings to Bi-weekly.
 * I figured out how to add it to the calendar but I can't figure out how to change the date and time." The Hub's
 * Calendar: every 2 weeks, and move one date to another (20261226120000). Invented people only (the repository is public).
 */
const SD: MeetingDetails = { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: 2, startTime: "10:00", minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo"], href: "/meetings/stc-sd-one", everyWeeks: 1, firstDate: null };
const DAY: CalendarEvent = { id: "hub:meeting:stc-sd-one:2026-12-08", source: "leadership-hub", kind: "meeting", title: "Example SD L10", date: "2026-12-08", startTime: "10:00", minutes: 60, href: "/meetings/stc-sd-one", meetingKey: "stc-sd-one" };
const view = { from: "2026-11-29", to: "2027-01-09", events: [DAY], notes: [] };
const openEditor = async () => {
  await userEvent.click(screen.getAllByRole("button", { name: /Example SD L10 on 2026-12-08: edit time/ })[0]);
  return screen.getByRole("form", { name: "Set Example SD L10 day and time" });
};

describe('"change the time and date of my meetings to Bi-weekly" (1 Dec 2026)', () => {
  it("sets every 2 weeks from the Tuesday it was opened on", async () => {
    const saveSchedule = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-12" today="2026-12-02" view={view} meetings={[SD]} canEditSchedules saveSchedule={saveSchedule} saveOccurrence={vi.fn()} />);
    const form = await openEditor();
    await userEvent.selectOptions(within(form).getByLabelText("Repeats"), "Every 2 weeks (bi-weekly)");
    expect((within(form).getByLabelText("A date it is held on") as HTMLInputElement).value).toBe("2026-12-08");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-sd-one", weekday: 2, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-08" });
  });

  it("the panel says every other Tuesday", async () => {
    render(<CalendarView month="2026-12" today="2026-12-02" view={view} meetings={[{ ...SD, everyWeeks: 2, firstDate: "2026-12-08" }]} />);
    await userEvent.click(screen.getAllByRole("button", { name: "Example SD L10: details" })[0]);
    expect(screen.getByRole("region", { name: "Example SD L10 details" }).textContent).toMatch(/Every other Tuesday at 10:00 AM CT · 60 min/);
  });
});

describe('"I can\'t figure out how to change the date and time" (1 Dec 2026)', () => {
  it("moves Tue, Dec 8 to Thu, Dec 10: the new date first, then the usual date cancelled", async () => {
    const saveOccurrence = vi.fn(async () => ({ ok: true as const }));
    render(<CalendarView month="2026-12" today="2026-12-02" view={view} meetings={[SD]} canEditSchedules saveSchedule={vi.fn()} saveOccurrence={saveOccurrence} />);
    const form = await openEditor();
    await userEvent.click(within(form).getByRole("radio", { name: "Move Tue, Dec 8 to another date" }));
    await userEvent.type(within(form).getByLabelText("New date"), "2026-12-10");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveOccurrence.mock.calls).toEqual([
      [{ key: "stc-sd-one", date: "2026-12-10", time: "10:00", minutes: 60, cancelled: false }],
      [{ key: "stc-sd-one", date: "2026-12-08", time: null, minutes: null, cancelled: true }],
    ]);
  });
});
