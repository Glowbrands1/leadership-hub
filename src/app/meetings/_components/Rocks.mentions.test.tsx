import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { MentionRoster } from "@/components/Mentions";
import { makeToken } from "@/lib/mentions/mentions";
import type { Rock } from "@/lib/meetings/types";
import { Rocks } from "./Rocks";

const SAM = { id: "00000000-0000-4000-8000-0000000000a2", name: "Sam Sample" };
const start: Rock[] = [{ id: "r1", title: "Grow", owner: "Company", status: "on-track", milestones: [{ id: "m1", text: "First", done: false }] }];

function Harness() {
  const [rocks, setRocks] = useState(start);
  return (
    <MentionRoster value={[SAM]}>
      <Rocks rocks={rocks} onChange={setRocks} people={["Sam Sample"]} today="2026-11-04" />
      <div data-testid="stored">{JSON.stringify(rocks)}</div>
    </MentionRoster>
  );
}

describe("Rocks: @ people in milestones and notes", () => {
  it("offers the people of the meeting in a new milestone, an existing milestone and the notes, and stores a mention token", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Edit Grow" })); // the rock opens in the side panel now, not inline (QA, 15 Nov 2026), so its row button reads "Edit …" instead of "Expand …"

    await user.type(screen.getByRole("combobox", { name: "Milestone text" }), " ask @sa");
    await user.click(within(screen.getByRole("listbox", { name: "People you can mention" })).getByRole("option", { name: "Sam Sample" }));
    expect(screen.getByTestId("stored").textContent).toContain(makeToken(SAM));

    await user.type(screen.getByRole("combobox", { name: "Add milestone" }), "call @sa");
    expect(within(screen.getByRole("listbox", { name: "People you can mention" })).getByRole("option", { name: "Sam Sample" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.type(screen.getByRole("combobox", { name: "Notes for Grow" }), "ping @sa");
    expect(within(screen.getByRole("listbox", { name: "People you can mention" })).getByRole("option", { name: "Sam Sample" })).toBeInTheDocument();
  });

  it("an ordinary Enter in Add milestone still adds the milestone", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Edit Grow" })); // the rock opens in the side panel now, not inline (QA, 15 Nov 2026), so its row button reads "Edit …" instead of "Expand …"
    await user.type(screen.getByRole("combobox", { name: "Add milestone" }), "Second step{Enter}");
    expect(screen.getByTestId("stored").textContent).toContain("Second step");
  });
});
