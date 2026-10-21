import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { L10View } from "./L10View";

describe("L10 meeting", () => {
  it("renders the agenda, scorecard, rocks, to-dos and issues", () => {
    render(<L10View />);
    expect(screen.getByRole("heading", { name: /Leadership L10 · Tuesday, Oct 27/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Agenda · 90 min" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Scorecard" })).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    expect(within(screen.getByRole("region", { name: "Issues" })).getAllByRole("button", { name: /^\d/ })).toHaveLength(4);
  });

  it("adds an issue", async () => {
    const user = userEvent.setup();
    render(<L10View />);
    await user.click(screen.getByRole("button", { name: "Add issue" }));
    const dialog = screen.getByRole("dialog", { name: "Add issue" });
    await user.type(within(dialog).getByLabelText("Issue"), "Front desk tablet keeps rebooting");
    await user.click(within(dialog).getByRole("button", { name: "Add issue" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Front desk tablet keeps rebooting")).toBeInTheDocument();
  });

  it("solves an issue into a new to-do", async () => {
    const user = userEvent.setup();
    render(<L10View />);
    await user.click(screen.getByRole("button", { name: /Springfield staffing for evening shifts/ }));
    await user.click(screen.getByRole("button", { name: "Solve + create to-do" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
    expect(screen.getByLabelText(/Springfield staffing for evening shifts/)).not.toBeChecked();
    expect(within(screen.getByRole("region", { name: "Issues" })).queryByText(/Springfield staffing/)).not.toBeInTheDocument();
  });

  it("toggles a to-do and cycles a rock status", async () => {
    const user = userEvent.setup();
    render(<L10View />);
    const todo = screen.getByLabelText(/Send Q4 promo calendar/);
    await user.click(todo);
    expect(todo).toBeChecked();
    await user.click(screen.getByRole("button", { name: /Roll out new membership tiers: Off track/ }));
    expect(screen.getByRole("button", { name: /Roll out new membership tiers: On track/ })).toBeInTheDocument();
  });

  it("edits a scorecard value and recolors it", async () => {
    const user = userEvent.setup();
    render(<L10View />);
    await user.click(screen.getByRole("button", { name: /New memberships week 2: 108, off track/ }));
    const input = screen.getByLabelText("New memberships week 2");
    await user.clear(input);
    await user.type(input, "125{Enter}");
    expect(screen.getByRole("button", { name: /New memberships week 2: 125, on track/ })).toBeInTheDocument();
  });

  it("runs a meeting and records it in past meetings", async () => {
    const user = userEvent.setup();
    render(<L10View />);
    await user.click(screen.getByRole("button", { name: "Start meeting" }));
    expect(screen.getByTestId("meeting-timer")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next: Scorecard" }));
    expect(screen.getByRole("button", { name: /2 · Scorecard/ }).closest("li")).toHaveAttribute("aria-current", "step");
    await user.click(screen.getByRole("button", { name: "End meeting" }));
    await user.click(screen.getByRole("button", { name: "Save and end" }));
    expect(screen.getByRole("button", { name: "Start meeting" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Past meetings" }));
    expect(within(screen.getByRole("dialog", { name: "Past meetings" })).getAllByRole("row")).toHaveLength(6); // header + 5
  });
});
