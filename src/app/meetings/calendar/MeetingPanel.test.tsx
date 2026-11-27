import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MeetingDetails } from "@/lib/calendar/schedules";
import type { CalendarEvent } from "@/lib/calendar/types";
import { CalendarView } from "./CalendarView";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("./actions", () => ({ saveReminderAction: vi.fn(), deleteReminderAction: vi.fn(), saveScheduleAction: vi.fn() }));

/** Invented people only (the repository is public). */
const MEETINGS: MeetingDetails[] = [
  { key: "bcs-dm", name: "BCS DM L10", team: "BCS District Managers", weekday: 2, startTime: "10:00", minutes: 90, leader: "Pat Example", attendees: ["Pat Example", "Sam Sample"], href: "/meetings/bcs-dm" },
  { key: "stc-sd-one", name: "Example SD L10", team: "STC Salon Directors", weekday: null, startTime: null, minutes: 60, leader: "Lee Demo", attendees: ["Lee Demo"], href: "/meetings/stc-sd-one" },
];
const EVENT: CalendarEvent = { id: "m1", source: "leadership-hub", kind: "meeting", title: "BCS DM L10", date: "2026-12-01", startTime: "10:00", minutes: 90, href: "/meetings/bcs-dm", meetingKey: "bcs-dm" };
const view = { from: "2026-11-29", to: "2027-01-09", events: [EVENT], notes: [] };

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
    await userEvent.selectOptions(within(form).getByRole("combobox"), "Thursday");
    const time = form.querySelector('input[type="time"]') as HTMLInputElement;
    await userEvent.type(time, "14:00");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "stc-sd-one", weekday: 4, time: "14:00", minutes: 60 });
    expect(refresh).toHaveBeenCalled();
  });

  it("says why a save was refused", async () => {
    const saveSchedule = vi.fn(async () => ({ ok: false as const, reason: "forbidden" as const }));
    render(<CalendarView month="2026-12" today="2026-12-01" view={view} meetings={MEETINGS} canEditSchedules saveSchedule={saveSchedule} />);
    await userEvent.click(screen.getAllByRole("button", { name: "BCS DM L10: details" })[0]);
    await userEvent.click(screen.getByRole("button", { name: "Edit day and time" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toMatch(/Only hub admins/);
  });
});
