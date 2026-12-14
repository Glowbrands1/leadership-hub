import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({ markReadAction: vi.fn(), markAllReadAction: vi.fn(), setPrefAction: vi.fn() }));
import type { AppNotification } from "@/lib/notifications/types";
import { NotificationsView } from "./NotificationsView";
import { SettingsForm } from "./settings/SettingsForm";
import { DEFAULT_PREFS } from "@/lib/notifications/logic";

const NOW = Date.parse("2026-11-01T12:00:00Z");
const note = (o: Partial<AppNotification>): AppNotification => ({
  id: "a1", kind: "mention", meeting_key: "leadership", meeting_name: "Leadership L10", item_id: "issues:i1", excerpt: "Please look", actor_id: null,
  actor_name: "Pat Example", count: 1, created_at: "2026-11-01T11:55:00Z", updated_at: "2026-11-01T11:55:00Z", read_at: null, ...o,
});

describe("NotificationsView", () => {
  it("lists notes with their meeting link and shows markup in an excerpt as plain text", () => {
    render(<NotificationsView now={NOW} initial={[note({ excerpt: "<img src=x onerror=alert(1)> hi" })]} markRead={vi.fn()} markAll={vi.fn()} />);
    expect(screen.getByText("Pat Example mentioned you")).toBeTruthy();
    expect(screen.getByText("<img src=x onerror=alert(1)> hi")).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByRole("link", { name: /mentioned you/ }).getAttribute("href")).toBe("/meetings/leadership");
    expect(screen.getByText("1 unread")).toBeTruthy();
  });
  it("marks everything read", async () => {
    const markAll = vi.fn().mockResolvedValue({ ok: true });
    render(<NotificationsView now={NOW} initial={[note({}), note({ id: "a2" })]} markRead={vi.fn()} markAll={markAll} />);
    await userEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(screen.getByText("You are all caught up.")).toBeTruthy());
    expect(markAll).toHaveBeenCalledOnce();
  });
  it("puts a note back to unread and says so when marking fails", async () => {
    const markAll = vi.fn().mockResolvedValue({ ok: false });
    render(<NotificationsView now={NOW} initial={[note({})]} markRead={vi.fn()} markAll={markAll} />);
    await userEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Could not mark everything/);
    expect(screen.getByText("1 unread")).toBeTruthy();
  });
  it("marks a note read when it is opened", async () => {
    const markRead = vi.fn().mockResolvedValue({ ok: true });
    render(<NotificationsView now={NOW} initial={[note({})]} markRead={markRead} markAll={vi.fn()} />);
    await userEvent.click(screen.getByRole("link", { name: /mentioned you/ }));
    expect(markRead).toHaveBeenCalledWith(["a1"]);
  });
  it("explains an empty list", () => {
    render(<NotificationsView now={NOW} initial={[]} markRead={vi.fn()} markAll={vi.fn()} />);
    expect(screen.getByText(/No notifications yet/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Mark all read" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("promises an admin's quiet bell mentions only", () => {
    render(<NotificationsView now={NOW} initial={[]} quiet markRead={vi.fn()} markAll={vi.fn()} />);
    expect(screen.getByText("No notifications yet. You will see a note here when someone mentions you.")).toBeTruthy();
  });
});

describe("SettingsForm", () => {
  it("shows every kind with its default and saves a change", async () => {
    const setPref = vi.fn().mockResolvedValue({ ok: true });
    render(<SettingsForm initial={DEFAULT_PREFS} setPref={setPref} />);
    // 8 until the meeting-activity switches were added (23 Nov 2026): a to-do, rock or headline is added / done / archived.
    // 12 since "A meeting's time changes" (the owner, 27 Nov 2026: notified of time changes); changed on purpose.
    // 13 since "AI Training work is waiting for review" (Pau, 3 Dec 2026: "she should get notified too in the leadership hub").
    expect(screen.getAllByRole("checkbox")).toHaveLength(13);
    expect((screen.getByLabelText(/A meeting's time changes/) as HTMLInputElement).checked).toBe(true);
    for (const label of [/A to-do, rock or headline is added/, /A to-do or rock is done/, /A rock is archived/]) {
      expect((screen.getByLabelText(label) as HTMLInputElement).checked).toBe(true);
    }
    // Kinds the hub never sends are not offered.
    expect(screen.queryByLabelText(/An assistant suggestion is waiting/)).toBeNull();
    expect(screen.queryByLabelText(/Someone edits something of mine/)).toBeNull();
    // Notes sent through the assistant: on by default, and each person can switch them off.
    expect((screen.getByLabelText(/Someone sends me a note/) as HTMLInputElement).checked).toBe(true);
    // "An issue is added" is on by default since 23 Nov 2026 (every attendee hears about adds); switching it off saves.
    expect((screen.getByLabelText(/An issue is added/) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByLabelText(/An issue is added/));
    expect(setPref).toHaveBeenCalledWith("issue_added", false);
    expect((await screen.findByRole("status")).textContent).toMatch(/An issue is added is off/);
  });
  it("switches back and says so when saving fails", async () => {
    render(<SettingsForm initial={DEFAULT_PREFS} setPref={vi.fn().mockResolvedValue({ ok: false })} />);
    await userEvent.click(screen.getByLabelText(/Someone mentions me/));
    await waitFor(() => expect((screen.getByLabelText(/Someone mentions me/) as HTMLInputElement).checked).toBe(true));
    expect(screen.getByRole("status").textContent).toMatch(/Could not save/);
  });
});
