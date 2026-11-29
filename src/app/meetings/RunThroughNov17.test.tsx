import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import { MEMBERS, FULL_NAMES } from "@/lib/meetings/config";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

// The DM L10 run-through (owner's email, 17 Nov 2026), on the Hub's own page. Synthetic meeting data.
const info: MeetingInfo = { key: "bcs-dm", name: "BCS DM L10", team: "BCS District Managers", cadence: "Tuesdays · 90 min", description: "" };
const names = MEMBERS["bcs-dm"].map((f) => FULL_NAMES[f] ?? f);
const timer = { started: true, running: true, startedAt: Date.now(), leader: "someone-else", leaderLabel: "x", sessionId: "s9" };
const view = (doc: Record<string, unknown>, mentionPeople: { id: string; name: string }[] = []) => {
  const save = vi.fn().mockResolvedValue({ ok: true, version: 4, updatedAt: "2026-11-17T00:00:00Z" } satisfies SaveOutcome);
  const initial: LoadedMeeting = { version: 3, updatedAt: null, doc };
  render(<MeetingView info={info} initial={initial} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "me", label: "me" }} mentionPeople={mentionPeople} pollMs={0} debounceMs={0} today="2026-11-17" />);
  return save;
};

describe("Conclude: \"Make sure every meeting attendee can submit their own meeting rating.\"", () => {
  it("the signed-in attendee's row is first, marked (you), and saves their rating; Not rated yet lists the rest", async () => {
    const me = names[1];
    const save = view({ attendees: names.map((name, n) => ({ id: `att-${n}`, name, role: "", shared: true, rating: null })), timer }, [{ id: "me", name: me }]);
    fireEvent.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /Wrap-up|Conclude/ }));
    expect(within(screen.getByRole("region", { name: "Ratings" })).getAllByRole("group")[0].getAttribute("aria-label")).toBe(`Rating for ${me}`);
    expect(screen.getByText("(you)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `${me}: 9` }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect((save.mock.calls.at(-1)![2] as { attendees: { name: string; rating: number | null }[] }).attendees.find((a) => a.name === me)?.rating).toBe(9);
    expect(screen.getByTestId("ratings-waiting").textContent).not.toContain(me);
  });

  it("someone with the meeting's role who is not on its display list still gets a row and can rate", async () => {
    const save = view({ attendees: [], timer }, [{ id: "me", name: "Dana Fenn" }]);
    fireEvent.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /Wrap-up|Conclude/ }));
    fireEvent.click(screen.getByRole("button", { name: "Dana Fenn: 10" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect((save.mock.calls.at(-1)![2] as { attendees: { name: string; rating: number | null }[] }).attendees.find((a) => a.name === "Dana Fenn")?.rating).toBe(10);
  });
});

// The 23 Nov 2026 audit of every meeting tab: a signed-in person not on the meeting's people list (not a member, or the
// list did not load) had no "(you)" row at Conclude, so no way to give their own rating.
describe("Conclude: a signed-in person not on the meeting's people list can still rate", () => {
  const signedIn = (name: string, doc: Record<string, unknown>) => {
    const save = vi.fn().mockResolvedValue({ ok: true, version: 4, updatedAt: "t" } satisfies SaveOutcome);
    render(<MeetingView info={info} initial={{ version: 3, updatedAt: null, doc }} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "me", label: "me", name }} mentionPeople={[]} pollMs={0} debounceMs={0} today="2026-11-17" />);
    fireEvent.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /Wrap-up|Conclude/ }));
    return save;
  };
  const rows = [
    { id: "att-a", name: "Avery Quill", role: "", shared: true, rating: null },
    { id: "att-b", name: "Bo Lark", role: "", shared: true, rating: 8 },
  ];

  it("an attendee whose first name is their sign-in name is them: (you), no second row", async () => {
    // A member of this meeting's list whose first name no other member has; they sign in with that first name only.
    const first = (n: string) => n.split(/\s+/)[0];
    const member = names.find((n) => /\s/.test(n) && names.filter((m) => first(m) === first(n)).length === 1)!;
    const save = signedIn(first(member), { attendees: rows, timer });
    const labels = within(screen.getByRole("region", { name: "Ratings" })).getAllByRole("group").map((g) => g.getAttribute("aria-label"));
    expect(labels[0]).toBe(`Rating for ${member}`);
    expect(labels).not.toContain(`Rating for ${first(member)}`);
    expect(screen.getByText("(you)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `${member}: 9` }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect((save.mock.calls.at(-1)![2] as { attendees: { name: string; rating: number | null }[] }).attendees.find((a) => a.name === member)?.rating).toBe(9);
  });

  it("someone matching no attendee gets a row under their sign-in name and can rate", async () => {
    const save = signedIn("Dana Fenn", { attendees: rows, timer });
    expect(within(screen.getByRole("region", { name: "Ratings" })).getAllByRole("group")[0].getAttribute("aria-label")).toBe("Rating for Dana Fenn");
    fireEvent.click(screen.getByRole("button", { name: "Dana Fenn: 7" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect((save.mock.calls.at(-1)![2] as { attendees: { name: string; rating: number | null }[] }).attendees.find((a) => a.name === "Dana Fenn")?.rating).toBe(7);
  });
});

describe("Scorecard: \"Please center it within the main content area ... without scrolling to the bottom of the page to access the horizontal scrollbar.\"", () => {
  it("draws the Bloom table full width under the agenda, centred, in a window-high scroll box with Newer / Older weeks", () => {
    view({ weekEndings: ["11/08/2026", "11/15/2026"], scorecard: [{ id: "m1", metric: "Sales", owner: names[0], goal: "≥ 5", goalValue: 5, higherIsBetter: true, format: "number", weeks: [4, 6] }] });
    fireEvent.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /Metrics|Scorecard/ }));
    const table = screen.getByTestId("bloom-scorecard");
    expect(screen.getByTestId("scorecard-full-width").contains(table)).toBe(true);
    expect(table.parentElement!.className).toContain("mx-auto");
    expect(table.className).toContain("overflow-auto");
    table.scrollBy = vi.fn();
    fireEvent.click(screen.getByRole("button", { name: "Show older weeks" }));
    expect(table.scrollBy).toHaveBeenCalled();
  });
});
