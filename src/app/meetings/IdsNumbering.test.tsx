import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { currentNumber, numberedIssues, setNumber } from "@/lib/meetings/doc";
import type { Issue, MeetingDoc } from "@/lib/meetings/types";
import { Ids } from "./_components/Ids";

vi.mock("canvas-confetti", () => ({ default: () => {} }));

// The Leadership L10's IDS: the facilitator numbers this meeting's 1, 2 and 3 on the list itself, instead of per-person
// ranking (the owner's request and mock, 15 Nov 2026). Invented issues and people only.
const issue = (id: string, title: string, over: Partial<Issue> = {}): Issue => ({ id, title, notes: "", resolved: false, ...over });
const ISSUES = [issue("a", "Alpha issue", { owner: "Avery Quill" }), issue("b", "Bravo issue"), issue("c", "Charlie issue"), issue("d", "Delta issue", { votes: { u9: { rank: 1, name: "Bo Lark" } } })];

function Harness({ meetingKey = "leadership", session = "s-2026-11-16", issues = ISSUES, onDoc }: { meetingKey?: string; session?: string; issues?: Issue[]; onDoc?: (d: MeetingDoc) => void }) {
  const [doc, setDoc] = useState({ issues, todos: [], rocks: [], headlines: [], attendees: [] } as unknown as MeetingDoc);
  return (
    <Ids
      doc={doc}
      edit={(fn) =>
        setDoc((d) => {
          const next = fn(d);
          onDoc?.(next);
          return next;
        })
      }
      session={session}
      meetingKey={meetingKey}
      attendees={[{ name: "Avery Quill" }, { name: "Bo Lark" }]}
    />
  );
}

const titles = (list: string) => within(screen.getByRole("list", { name: list })).queryAllByRole("listitem").map((li) => li.querySelector("button[aria-expanded]")?.textContent ?? li.textContent);

describe("facilitator numbering: the doc helpers", () => {
  const S = "s1";
  it("sets, moves (a number belongs to one issue) and clears a number, in this session only", () => {
    let xs = setNumber(ISSUES, "a", 2, S);
    expect(currentNumber(xs[0], S)).toBe(2);
    xs = setNumber(xs, "c", 2, S); // giving 2 to another issue takes it off the first
    expect([currentNumber(xs[0], S), currentNumber(xs[2], S)]).toEqual([null, 2]);
    xs = setNumber(xs, "c", 2, S); // the chosen number again clears it
    expect(xs.every((i) => currentNumber(i, S) === null)).toBe(true);
    expect(xs[2]).not.toHaveProperty("rank");
    expect(xs[2]).not.toHaveProperty("rankSession");
  });
  it("sorts 1 → 3; a number from another session (the next meeting) or an old shared rank is not current", () => {
    let xs = setNumber(setNumber(setNumber(ISSUES, "d", 1, S), "a", 3, S), "b", 2, S);
    expect(numberedIssues(xs, S).map((i) => i.title)).toEqual(["Delta issue", "Bravo issue", "Alpha issue"]);
    expect(numberedIssues(xs, "s2")).toEqual([]);
    xs = [...xs, issue("e", "Old shared", { rank: 1 })];
    expect(currentNumber(xs[4], S)).toBeNull();
    // Another session's number is left alone when this session gives the same number.
    const next = setNumber(xs, "c", 1, "s2");
    expect(next.find((i) => i.id === "d")).toMatchObject({ rank: 1, rankSession: S });
  });
  it("solved and long-term issues carry no current number", () => {
    const xs = setNumber(ISSUES, "a", 1, "s1");
    expect(currentNumber({ ...xs[0], resolved: true }, "s1")).toBeNull();
    expect(currentNumber({ ...xs[0], term: "long" }, "s1")).toBeNull();
  });
});

// Changed on purpose 17 Nov 2026. The owner: "I also don't love the current 1/2/3 setup on the Leadership L10 and would
// like that revised", and from the DM L10 run-through the same day: "We need to assign topics a priority of 1, 2, 3,
// etc., and have them move into that order as we select them. We should then work through and solve issues in that
// order." The three 1 / 2 / 3 buttons on each issue became one numbered circle (1, 2, 3 …), the same on the DM L10s.
describe("IDS numbering: the Leadership L10", () => {
  const circles = () => screen.getAllByTestId("priority-number").map((b) => b.textContent);

  it("has one numbered circle on each open short-term row and no per-person ranking or Everyone's top three", () => {
    render(<Harness />);
    expect(screen.queryByRole("region", { name: "Everyone's top three" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Rank by you/ })).toBeNull();
    expect(screen.queryByRole("group", { name: /^Number for this meeting/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Set priority: Alpha issue" })).toHaveAttribute("aria-pressed", "false");
    expect(titles("Open issues")).toEqual(["Alpha issue", "Bravo issue", "Charlie issue", "Delta issue"]);
  });

  // Changed on purpose (30 Nov 2026): only the top three at a time. The owner: "please only allow the top 3 rankings at
  // a time. we should not be able to number past 3. once those 3 topics are solved, we will re-rank the next 3 topics."
  it("assigns topics a priority of 1, 2, 3, and they move into that order as we select them; a fourth cannot be numbered", async () => {
    const saved: MeetingDoc[] = [];
    const user = userEvent.setup();
    render(<Harness onDoc={(d) => saved.push(d)} />);
    for (const t of ["Charlie issue", "Alpha issue", "Delta issue", "Bravo issue"]) await user.click(screen.getByRole("button", { name: `Set priority: ${t}` }));
    expect(titles("Open issues")).toEqual(["Charlie issue", "Alpha issue", "Delta issue", "Bravo issue"]);
    expect(circles()).toEqual(["1", "2", "3", ""]);
    expect(screen.getByRole("button", { name: "Set priority: Bravo issue" })).toHaveAttribute("aria-disabled", "true");
    // Clearing #2 closes the gap and frees a number for the fourth.
    await user.click(screen.getByRole("button", { name: "Priority 2: Alpha issue" }));
    await user.click(screen.getByRole("button", { name: "Set priority: Bravo issue" }));
    expect(titles("Open issues")).toEqual(["Charlie issue", "Delta issue", "Bravo issue", "Alpha issue"]);
    expect(circles()).toEqual(["1", "2", "3", ""]);
    // Stored on the issue; stored per-person votes are left in the data, unused.
    const last = saved.at(-1)!.issues;
    expect(last.find((i) => i.id === "c")).toMatchObject({ priority: true, priorityOrder: 1 });
    expect(last.find((i) => i.id === "a")).not.toHaveProperty("priority");
    expect(last.find((i) => i.id === "d")!.votes).toEqual({ u9: { rank: 1, name: "Bo Lark" } });
  });

  it("we then work through and solve issues in that order: solving the opened #1 opens the next, which becomes #1", async () => {
    const user = userEvent.setup();
    render(<Harness issues={[...ISSUES, issue("l", "Parked issue", { term: "long" })]} />);
    await user.click(screen.getByRole("button", { name: "Set priority: Bravo issue" }));
    await user.click(screen.getByRole("button", { name: "Set priority: Delta issue" }));
    await user.click(screen.getByRole("button", { name: "Bravo issue", expanded: false }));
    await user.click(within(screen.getByRole("region", { name: "Issue detail" })).getByRole("button", { name: "Solve" }));
    expect(screen.getByRole("button", { name: "Priority 1: Delta issue" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delta issue", expanded: true })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Long-term/ }));
    expect(screen.queryByRole("button", { name: /priority: Parked issue/i })).toBeNull();
  });

  it("numbers stay on the issues from one meeting to the next until they are solved or cleared", () => {
    const numbered = ISSUES.map((i) => (i.id === "b" ? { ...i, priority: true, priorityOrder: 1 } : i));
    render(<Harness session="s-this-week" issues={numbered} />);
    expect(titles("Open issues")[0]).toBe("Bravo issue");
    expect(circles()[0]).toBe("1");
  });

  it("other meetings: HR keeps per-person ranking; the DM, GM and SD L10s number their issues too", () => {
    const { unmount } = render(<Harness meetingKey="hr" />);
    expect(screen.getByRole("region", { name: "Everyone's top three" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Rank by you/ }).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("priority-number")).toBeNull();
    unmount();
  });

  it("the Maintenance L10 numbers its issues like Leadership: no everyone's top three box, no Rank buttons (Marissa, 17 Dec 2026)", () => {
    const { unmount } = render(<Harness meetingKey="maintenance" />);
    expect(screen.queryByRole("region", { name: "Everyone's top three" })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^Rank by you/ })).toHaveLength(0);
    expect(screen.getAllByTestId("priority-number").length).toBeGreaterThan(0);
    unmount();
  });
});
