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
const press = (user: ReturnType<typeof userEvent.setup>, n: number, title: string) => user.click(screen.getByRole("button", { name: `${n}: ${title}` }));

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

describe("facilitator numbering: the Leadership L10's IDS", () => {
  it("has a 1 · 2 · 3 picker on each open short-term row and no per-person ranking or Everyone's top three", () => {
    render(<Harness />);
    expect(screen.queryByRole("region", { name: "Everyone's top three" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Rank by you/ })).toBeNull();
    const picker = within(screen.getByRole("group", { name: "Number for this meeting: Alpha issue" }));
    expect(picker.getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([["1", "false"], ["2", "false"], ["3", "false"]]);
    expect(screen.getByText(/THIS MEETING’S 1, 2 AND 3/)).toBeInTheDocument();
    expect(screen.getByText(/REST OF THE LIST/)).toBeInTheDocument();
    expect(titles("This meeting's 1, 2 and 3")).toEqual(["No numbers yet. Press 1, 2 or 3 on an issue below."]);
    expect(titles("Open issues")).toEqual(["Alpha issue", "Bravo issue", "Charlie issue", "Delta issue"]);
  });

  it("numbered issues move to the top in 1 → 3 order with a Priority pill; #1 is tinted with its discussion notes open", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await press(user, 2, "Alpha issue");
    await press(user, 1, "Charlie issue");
    await press(user, 3, "Delta issue");
    expect(titles("This meeting's 1, 2 and 3")).toEqual(["Priority 1 Charlie issue", "Priority 2 Alpha issue", "Priority 3 Delta issue"]);
    expect(titles("Open issues")).toEqual(["Bravo issue"]);
    const [first, second] = within(screen.getByRole("list", { name: "This meeting's 1, 2 and 3" })).getAllByRole("listitem");
    expect(first.className).toContain("bg-sunny");
    expect(within(first).getByLabelText("Discussion notes")).toBeInTheDocument();
    expect(within(second).queryByLabelText("Discussion notes")).toBeNull(); // the others stay collapsed
    expect(second.className).not.toContain("bg-sunny");
  });

  it("each number belongs to one issue: giving 1 to another takes it off the first; pressing it again clears it", async () => {
    const saved: MeetingDoc[] = [];
    const user = userEvent.setup();
    render(<Harness onDoc={(d) => saved.push(d)} />);
    await press(user, 1, "Alpha issue");
    await press(user, 1, "Bravo issue");
    expect(titles("This meeting's 1, 2 and 3")).toEqual(["Priority 1 Bravo issue"]);
    expect(screen.getByRole("button", { name: "1: Alpha issue" })).toHaveAttribute("aria-pressed", "false");
    await press(user, 1, "Bravo issue");
    expect(titles("This meeting's 1, 2 and 3")).toEqual(["No numbers yet. Press 1, 2 or 3 on an issue below."]);
    // Stored per issue with the session; stored per-person votes are left in the data, unused.
    const last = saved.at(-1)!.issues;
    expect(last.find((i) => i.id === "b")).not.toHaveProperty("rank");
    expect(last.find((i) => i.id === "d")!.votes).toEqual({ u9: { rank: 1, name: "Bo Lark" } });
    expect(saved[0].issues.find((i) => i.id === "a")).toMatchObject({ rank: 1, rankSession: "s-2026-11-16" });
  });

  it("the next meeting (a new session) starts unnumbered; last meeting's numbers are not shown as current", () => {
    const numbered = setNumber(setNumber(ISSUES, "a", 1, "s-last-week"), "b", 2, "s-last-week");
    render(<Harness session="s-this-week" issues={numbered} />);
    expect(titles("This meeting's 1, 2 and 3")).toEqual(["No numbers yet. Press 1, 2 or 3 on an issue below."]);
    expect(screen.queryByTestId("number-pill")).toBeNull();
    expect(titles("Open issues")).toEqual(["Alpha issue", "Bravo issue", "Charlie issue", "Delta issue"]);
  });

  it("solving a numbered issue frees its number; long-term issues have no picker", async () => {
    const user = userEvent.setup();
    render(<Harness issues={[...ISSUES, issue("l", "Parked issue", { term: "long" })]} />);
    await press(user, 1, "Alpha issue");
    await user.click(screen.getByRole("button", { name: "Solve Alpha issue" }));
    expect(titles("This meeting's 1, 2 and 3")).toEqual(["No numbers yet. Press 1, 2 or 3 on an issue below."]);
    await user.click(screen.getByRole("tab", { name: /Long-term/ }));
    expect(screen.queryByRole("group", { name: "Number for this meeting: Parked issue" })).toBeNull();
  });

  it("other meetings are unchanged: Maintenance keeps per-person ranking; the DM L10s and BCS GM have no ranking or numbers", () => {
    const { unmount } = render(<Harness meetingKey="maintenance" />);
    expect(screen.getByRole("region", { name: "Everyone's top three" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Rank by you/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("group", { name: /^Number for this meeting/ })).toBeNull();
    unmount();
    for (const key of ["stc-dm", "bcs-dm", "bcs-gm"]) {
      const view = render(<Harness meetingKey={key} />);
      expect(screen.queryByRole("region", { name: "Everyone's top three" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^Rank by you/ })).toBeNull();
      expect(screen.queryByRole("group", { name: /^Number for this meeting/ })).toBeNull();
      expect(screen.queryByText(/THIS MEETING’S 1, 2 AND 3/)).toBeNull();
      view.unmount();
    }
  });
});
