import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CalendarView, clockLabel, dayLabel } from "./CalendarView";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe("CalendarView", () => {
  it("groups events by day with Central times, app labels, overdue badges and a note per failed source", () => {
    render(
      <CalendarView
        today="2026-11-30"
        view={{
          from: "2026-11-30",
          to: "2026-12-06",
          notes: ["Couldn't load Ask Bubbles' forms and reminders just now. Showing everything else. Refresh to try again."],
          events: [
            { id: "m1", source: "leadership-hub", kind: "meeting", title: "Leadership L10", date: "2026-11-30", startTime: "09:00", minutes: 90, href: "/meetings/leadership" },
            { id: "f1", source: "ask-sunny", kind: "form-follow-up", title: "Follow up: Example form", date: "2026-11-30", status: "overdue", location: "Example Salon", href: "https://sunny.example.test/forms/1" },
            { id: "m2", source: "leadership-hub", kind: "meeting", title: "STC DM L10", date: "2026-12-01", href: "/meetings/stc-dm" },
          ],
        }}
      />,
    );
    expect(screen.getByRole("status").textContent).toMatch(/Couldn't load Ask Bubbles/);
    const monday = within(screen.getByRole("region", { name: "Monday, Nov 30" }));
    expect(monday.getByText("9:00 AM CT · 90 min")).toBeTruthy();
    expect(monday.getByRole("link", { name: "Leadership L10" }).getAttribute("href")).toBe("/meetings/leadership");
    expect(monday.getByRole("link", { name: "Follow up: Example form" }).getAttribute("href")).toBe("https://sunny.example.test/forms/1");
    expect(monday.getByText("Overdue")).toBeTruthy();
    expect(monday.getByText(/Ask Sunny/)).toBeTruthy();
    expect(monday.getByText("Today")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Tuesday, Dec 1" })).getByText("Time not set")).toBeTruthy();
  });
  it("says so when there is nothing in range", () => {
    render(<CalendarView today="2026-11-30" view={{ from: "2026-11-30", to: "2026-12-06", notes: [], events: [] }} />);
    expect(screen.getByText(/Nothing on your calendar/)).toBeTruthy();
  });
  it("formats times and days", () => {
    expect(clockLabel("00:05")).toBe("12:05 AM");
    expect(clockLabel("12:00")).toBe("12:00 PM");
    expect(clockLabel("13:30")).toBe("1:30 PM");
    expect(dayLabel("2026-12-01")).toBe("Tuesday, Dec 1");
  });
});
