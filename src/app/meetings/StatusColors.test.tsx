import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StatusBadge } from "@/components/StatusBadge";
import type { Rock, Todo } from "@/lib/meetings/types";
import { Rocks } from "./_components/Rocks";
import { Todos } from "./_components/Todos";

const TODAY = "2026-11-01";
const plus = (n: number) => new Date(Date.UTC(2026, 10, 1 + n)).toISOString().slice(0, 10);

describe("StatusBadge", () => {
  it("always says the status in words, with a symbol, not colour alone", () => {
    render(
      <>
        <StatusBadge state="done" />
        <StatusBadge state="overdue" />
        <StatusBadge state="soon" />
      </>,
    );
    for (const [text, state] of [["Done", "done"], ["Overdue", "overdue"], ["Due soon", "soon"]] as const) {
      const badge = screen.getByText(text).closest("[data-status]")!;
      expect(badge).toHaveAttribute("data-status", state);
      expect(badge.textContent).toMatch(/[✓!◷]/);
      // Still readable in black and white when printed.
      expect(badge.className).toContain("print:border-black");
      expect(badge.className).toContain("print:text-black");
    }
  });
});

describe("to-do list badges", () => {
  const todo = (id: string, text: string, over: Partial<Todo>): Todo => ({ id, text, owner: "Pat Example", done: false, ...over });
  it("overdue red, due soon orange, done green, later or no date nothing", () => {
    const todos = [
      todo("a", "Past due", { dueDate: plus(-1) }),
      todo("b", "Due today", { dueDate: plus(0) }),
      todo("c", "Due in four", { dueDate: plus(4) }),
      todo("d", "No date", { due: "Next wk" }),
      todo("e", "Finished late", { dueDate: plus(-9), done: true }),
    ];
    render(<Todos todos={todos} onChange={vi.fn()} people={["Pat Example"]} today={TODAY} />);
    const row = (text: string) => within(screen.getByText(text).closest("li")!);
    expect(row("Past due").getByText("Overdue")).toBeInTheDocument();
    expect(row("Due today").getByText("Due soon")).toBeInTheDocument();
    expect(row("Due in four").queryByText(/Overdue|Due soon|Done/)).toBeNull();
    expect(row("No date").queryByText(/Overdue|Due soon|Done/)).toBeNull();
    expect(row("Finished late").getByText("Done")).toBeInTheDocument();
    expect(row("Finished late").queryByText("Overdue")).toBeNull();
  });
  it("keeps the carried badge from the weekly roll-over", () => {
    render(<Todos todos={[todo("a", "Rolled", { carryCount: 2, dueDate: plus(-2) })]} onChange={vi.fn()} people={[]} today={TODAY} />);
    expect(screen.getByText("carried 2w")).toBeInTheDocument();
    expect(screen.getByText("Overdue")).toBeInTheDocument();
  });
});

describe("rock list badges", () => {
  const rock = (id: string, title: string, over: Partial<Rock>): Rock => ({ id, title, owner: "Company", status: "on-track", milestones: [], ...over });
  const setup = (rocks: Rock[]) => render(<Rocks rocks={rocks} onChange={vi.fn()} people={["Pat Example"]} today={TODAY} />);

  it("overdue, due within 14 days, done, and otherwise the usual status look", () => {
    setup([
      rock("a", "Late rock", { dueDate: plus(-1) }),
      rock("b", "Soon rock", { dueDate: plus(14) }),
      rock("c", "Far rock", { dueDate: plus(15), status: "off-track" }),
      rock("d", "Finished rock", { dueDate: plus(-30), status: "done" }),
    ]);
    const card = (t: string) => within(screen.getByText(t).closest("div.border-t") as HTMLElement);
    expect(card("Late rock").getByText("Overdue")).toBeInTheDocument();
    expect(card("Soon rock").getByText("Due soon")).toBeInTheDocument();
    expect(card("Far rock").queryByText(/Overdue|Due soon/)).toBeNull();
    expect(card("Far rock").getByRole("button", { name: /Off track/ })).toBeInTheDocument();
    expect(card("Finished rock").queryByText("Overdue")).toBeNull();
    expect(card("Finished rock").getByRole("button", { name: /Done/ })).toHaveTextContent("Done");
  });

  it("milestones: done, overdue and due soon each get a labelled badge", async () => {
    const user = userEvent.setup();
    setup([
      rock("a", "Rock with steps", {
        milestones: [
          { id: "m1", text: "Finished step", done: true, dueDate: plus(-5) },
          { id: "m2", text: "Late step", done: false, dueDate: plus(-1) },
          { id: "m3", text: "Soon step", done: false, dueDate: plus(10) },
          { id: "m4", text: "Later step", done: false, dueDate: plus(40) },
        ],
      }),
    ]);
    await user.click(screen.getByRole("button", { name: "Edit Rock with steps" })); // the rock opens in the side panel now, not inline (QA, 15 Nov 2026), so its row button reads "Edit …" instead of "Expand …"
    const step = (t: string) => within(screen.getByDisplayValue(t).closest("li")!);
    expect(step("Finished step").getByText("Done")).toBeInTheDocument();
    expect(step("Late step").getByText("Overdue")).toBeInTheDocument();
    expect(step("Soon step").getByText("Due soon")).toBeInTheDocument();
    expect(step("Later step").queryByText(/Overdue|Due soon|Done/)).toBeNull();
  });
});
