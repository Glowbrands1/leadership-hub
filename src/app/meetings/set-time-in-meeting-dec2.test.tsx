import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MeetingDetails } from "@/lib/calendar/schedules";
import type { MeetingInfo } from "@/lib/meetings/types";
import { MeetingView } from "./MeetingView";
import type { EndFn } from "./_components/Conclude";
import type { SaveFn } from "./useMeetingSync";

const { refresh, saveSchedule } = vi.hoisted(() => ({ refresh: vi.fn(), saveSchedule: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }), usePathname: () => "/meetings/maintenance", useSearchParams: () => new URLSearchParams() }));
vi.mock("./calendar/actions", () => ({ saveScheduleAction: saveSchedule, saveOccurrenceAction: vi.fn(), saveReminderAction: vi.fn(), deleteReminderAction: vi.fn() }));

/**
 * The owner, 2 Dec 2026: "Can we also set time inside the meetings not just calendar". Edit time at the top of the
 * meeting page opens the Calendar's form (every week, every 2 weeks, one date, or move a date). Synthetic data only.
 */
const info: MeetingInfo = { key: "maintenance", name: "Test meeting", team: "Test team", cadence: "Wednesdays · 60 min", description: "" };
const SCHEDULE: MeetingDetails = { key: "maintenance", name: "Test meeting", team: "Test team", weekday: 3, startTime: "10:00", minutes: 60, leader: null, attendees: [], href: "/meetings/maintenance", everyWeeks: 1, firstDate: null };
const view = (schedule: MeetingDetails | null, canEditSchedule = true) =>
  render(
    <MeetingView
      info={info}
      initial={{ version: 1, updatedAt: null, doc: {} }}
      save={vi.fn() as unknown as SaveFn}
      end={vi.fn() as unknown as EndFn}
      viewer={{ id: "u1", label: "pat@example.com" }}
      pollMs={0}
      today="2026-12-02"
      debounceMs={0}
      schedule={schedule}
      canEditSchedule={canEditSchedule}
    />,
  );

describe('"Can we also set time inside the meetings not just calendar" (2 Dec 2026)', () => {
  it("Edit time in the meeting saves every 2 weeks and reloads", async () => {
    saveSchedule.mockResolvedValue({ ok: true });
    view(SCHEDULE);
    await userEvent.click(screen.getByRole("button", { name: "Edit time" }));
    const form = screen.getByRole("form", { name: "Set Test meeting day and time" });
    await userEvent.selectOptions(within(form).getByLabelText("Repeats"), "Every 2 weeks (bi-weekly)");
    await userEvent.type(within(form).getByLabelText("A date it is held on"), "2026-12-09");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith({ key: "maintenance", weekday: 3, time: "10:00", minutes: 60, everyWeeks: 2, firstDate: "2026-12-09" });
    expect(refresh).toHaveBeenCalled();
  });

  it("the header shows the real schedule; without it, or without edit rights, there is no button", () => {
    view({ ...SCHEDULE, everyWeeks: 2, firstDate: "2026-12-09" });
    expect(document.body.textContent).toContain("Every other Wednesday at 10:00 AM CT · 60 min");
    document.body.innerHTML = "";
    view(null);
    expect(screen.queryByRole("button", { name: "Edit time" })).toBeNull();
    document.body.innerHTML = "";
    view(SCHEDULE, false);
    expect(screen.queryByRole("button", { name: "Edit time" })).toBeNull();
  });
});
