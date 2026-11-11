import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/notifications/actions", () => ({ unreadCountAction: vi.fn(), listNotificationsAction: vi.fn(), markReadAction: vi.fn(), markAllReadAction: vi.fn() }));
import { NOTIFICATIONS_CHANGED, NotificationBell } from "./NotificationBell";
import { Sidebar } from "./Sidebar";

vi.mock("next/navigation", () => ({ usePathname: () => "/meetings/leadership" }));

afterEach(() => vi.useRealTimers());

describe("NotificationBell", () => {
  it("shows the unread count and names it for screen readers", async () => {
    const read = vi.fn().mockResolvedValue(3);
    render(<NotificationBell read={read} />);
    expect(await screen.findByRole("button", { name: "Notifications, 3 unread" })).toBeTruthy();
    expect(screen.getByTestId("bell-count").textContent).toBe("3");
  });

  it("opens a pop-up with the notes instead of going to another page, and closes on Escape or a click outside", async () => {
    const user = userEvent.setup();
    const note = { id: "00000000-0000-4000-8000-000000000001", kind: "mention", meeting_key: "leadership", meeting_name: "Leadership L10", item_id: "rocks:1", excerpt: "see this", count: 1, actor_id: null, actor_name: "Curran Barrett", read_at: null, created_at: "2026-11-04T12:00:00Z", updated_at: "2026-11-04T12:00:00Z" };
    const list = vi.fn().mockResolvedValue({ ok: true, notifications: [note] });
    render(<NotificationBell read={vi.fn().mockResolvedValue(1)} list={list} />);
    await user.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
    const dialog = await screen.findByRole("dialog", { name: "Notifications" });
    expect(within(dialog).getByText("Curran Barrett mentioned you")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "See all" }).getAttribute("href")).toBe("/notifications");
    expect(screen.getByRole("button", { name: /Notifications/ }).getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    await screen.findByRole("dialog", { name: "Notifications" });
    await user.click(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says plainly when the notes cannot be loaded", async () => {
    const user = userEvent.setup();
    render(<NotificationBell read={vi.fn().mockResolvedValue(0)} list={vi.fn().mockResolvedValue({ ok: false })} />);
    await user.click(await screen.findByRole("button", { name: "Notifications" }));
    expect(await screen.findByText(/could not be loaded just now/)).toBeTruthy();
  });
  it("shows no number at zero and keeps the last number when a refresh fails", async () => {
    const read = vi.fn().mockResolvedValueOnce(0);
    render(<NotificationBell read={read} />);
    expect(await screen.findByRole("button", { name: "Notifications" })).toBeTruthy();
    expect(screen.queryByTestId("bell-count")).toBeNull();
    read.mockResolvedValueOnce(5).mockRejectedValueOnce(new Error("down")).mockResolvedValue(null);
    await act(async () => {
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    });
    expect(await screen.findByRole("button", { name: "Notifications, 5 unread" })).toBeTruthy();
    await act(async () => {
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    });
    expect(screen.getByRole("button", { name: "Notifications, 5 unread" })).toBeTruthy();
  });
  it("refreshes on a timer", async () => {
    vi.useFakeTimers();
    const read = vi.fn().mockResolvedValue(1);
    render(<NotificationBell read={read} refreshMs={1000} />);
    await act(async () => {});
    const first = read.mock.calls.length;
    await act(async () => {
      vi.advanceTimersByTime(2100);
    });
    expect(read.mock.calls.length).toBeGreaterThan(first);
  });
});

describe("Sidebar bell", () => {
  it("sits in the slim meeting bar and in the full sidebar when given, and is absent otherwise", () => {
    const { rerender } = render(<Sidebar bell={<a href="/notifications">bell</a>} passwordLink />);
    expect(screen.getByText("bell")).toBeTruthy(); // meeting bar
    rerender(<Sidebar bell={<a href="/notifications">bell</a>} mode="managers" />);
    expect(screen.getByText("bell")).toBeTruthy(); // meetings-only people see it too (their sidebar)
    rerender(<Sidebar mode="pending" />);
    expect(screen.queryByText("bell")).toBeNull();
  });
});

describe("NotificationBell ringing", () => {
  it("rings while anything is unread, stops while the list is open, and stops once everything is read", async () => {
    const user = userEvent.setup();
    let unread = 2;
    const read = vi.fn().mockImplementation(async () => unread);
    const list = vi.fn().mockResolvedValue({ ok: true, notifications: [] });
    render(<NotificationBell read={read} list={list} />);
    await screen.findByRole("button", { name: "Notifications, 2 unread" });
    expect(screen.getByTestId("bell-icon").getAttribute("data-ringing")).toBe("true");
    expect(screen.getByTestId("bell-icon").getAttribute("class")).toBe("bell-ringing");
    // Open: the person is looking, so it is still.
    await user.click(screen.getByRole("button", { name: /Notifications/ }));
    expect(screen.getByTestId("bell-icon").getAttribute("data-ringing")).toBe("false");
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("bell-icon").getAttribute("data-ringing")).toBe("true");
    // "Mark all read" announces the change; the count drops to 0 and the ringing stops.
    unread = 0;
    await act(async () => {
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    });
    await screen.findByRole("button", { name: "Notifications" });
    expect(screen.getByTestId("bell-icon").getAttribute("data-ringing")).toBe("false");
    expect(screen.getByTestId("bell-icon").getAttribute("class")).toBeNull();
  });

  it("does not ring with nothing unread", async () => {
    render(<NotificationBell read={vi.fn().mockResolvedValue(0)} />);
    await act(async () => {});
    expect(screen.getByTestId("bell-icon").getAttribute("data-ringing")).toBe("false");
  });
});
