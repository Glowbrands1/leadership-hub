import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ReminderCard, whenLabel } from "./ReminderCard";

vi.mock("@/app/meetings/calendar/actions", () => ({ saveReminderAction: vi.fn(), deleteReminderAction: vi.fn() }));

const part = { toolCallId: "call-1", result: { status: "draft_not_saved", title: "Order lamps", date: "2027-01-20", time: null, visibility: "only_me" } };

describe("ReminderCard", () => {
  it("saves only when the person presses Add, once per card, then says what was added, when and who can see it", async () => {
    window.localStorage.clear();
    const save = vi.fn(async () => ({ ok: true as const, id: "x", already: false }));
    render(<ReminderCard part={part} save={save} />);
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText(/not added yet/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add to calendar" }));
    expect(save).toHaveBeenCalledWith({ title: "Order lamps", date: "2027-01-20", time: null, visibility: "only_me", ref: "r-call-1" });
    const done = screen.getByRole("region", { name: "Reminder added" });
    expect(done.textContent).toMatch(/Order lamps/);
    expect(done.textContent).toMatch(/Wed, Jan 20, 2027, all day/);
    expect(done.textContent).toMatch(/Only me: Only you see it\./);
  });
  it("shows the database's refusal and keeps the card", async () => {
    window.localStorage.clear();
    render(<ReminderCard part={{ ...part, toolCallId: "call-2" }} save={async () => ({ ok: false, reason: "limit" })} />);
    await userEvent.click(screen.getByRole("button", { name: "Add to calendar" }));
    expect(screen.getByRole("alert").textContent).toMatch(/most reminders allowed this hour/);
    expect(screen.getByRole("button", { name: "Add to calendar" })).toBeTruthy();
  });
  it("labels times in CT", () => {
    expect(whenLabel("2026-12-04", "14:00")).toBe("Fri, Dec 4, 2026, 2:00 PM CT");
  });
});
