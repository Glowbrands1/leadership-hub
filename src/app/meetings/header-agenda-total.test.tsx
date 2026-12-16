import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MeetingDetails } from "@/lib/calendar/schedules";
import { agendaMinutes, cadenceLabel, MEETING_KEYS } from "@/lib/meetings/config";
import type { MeetingInfo } from "@/lib/meetings/types";
import { MeetingView } from "./MeetingView";
import type { EndFn } from "./_components/Conclude";
import type { SaveFn } from "./useMeetingSync";

const { saveSchedule } = vi.hoisted(() => ({ saveSchedule: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/meetings/stc-dm", useSearchParams: () => new URLSearchParams() }));
vi.mock("./calendar/actions", () => ({ saveScheduleAction: saveSchedule, saveOccurrenceAction: vi.fn(), saveReminderAction: vi.fn(), deleteReminderAction: vi.fn() }));

/**
 * Pau, 17 Dec 2026: a meeting's header length comes from its agenda total, for every meeting. The STC DM and BCS DM
 * headers said 90 min (their calendar length) while their agendas add up to 58 and 70. The calendar length is unchanged.
 * Synthetic data only.
 */
const view = (key: string, minutes: number) => {
  const info: MeetingInfo = { key, name: "Test meeting", team: "Test team", cadence: "Mondays · 90 min", description: "" };
  const schedule: MeetingDetails = { key, name: "Test meeting", team: "Test team", weekday: 1, startTime: "09:00", minutes, leader: null, attendees: [], href: `/meetings/${key}`, everyWeeks: 1, firstDate: null };
  return render(
    <MeetingView info={info} initial={{ version: 1, updatedAt: null, doc: {} }} save={vi.fn() as unknown as SaveFn} end={vi.fn() as unknown as EndFn}
      viewer={{ id: "u1", label: "pat@example.com" }} pollMs={0} today="2026-12-14" debounceMs={0} schedule={schedule} canEditSchedule />,
  );
};

describe("the header length is the agenda total (17 Dec 2026)", () => {
  it("STC DM and BCS DM show 58 and 70 min, not their 90-minute calendar length", () => {
    view("stc-dm", 90);
    expect(document.body.textContent).toContain("Mondays at 9:00 AM CT · 58 min");
    expect(document.body.textContent).not.toContain("90 min");
    document.body.innerHTML = "";
    view("bcs-dm", 90);
    expect(document.body.textContent).toContain("Mondays at 9:00 AM CT · 70 min");
  });

  it("the calendar length is left as it is: Edit time still saves the stored 90 minutes", async () => {
    saveSchedule.mockResolvedValue({ ok: true });
    view("stc-dm", 90);
    await userEvent.click(screen.getByRole("button", { name: "Edit time" }));
    await userEvent.click(within(screen.getByRole("form", { name: "Set Test meeting day and time" })).getByRole("button", { name: "Save" }));
    expect(saveSchedule).toHaveBeenCalledWith(expect.objectContaining({ key: "stc-dm", minutes: 90 }));
  });

  it("every meeting's cadence line shows its agenda total", () => {
    for (const key of MEETING_KEYS) expect(cadenceLabel(key, "Weekly · 90 min")).toBe(`Weekly · ${agendaMinutes(key)} min`);
    expect([agendaMinutes("stc-dm"), agendaMinutes("bcs-dm"), agendaMinutes("leadership"), agendaMinutes("maintenance")]).toEqual([58, 70, 90, 60]);
  });
});
