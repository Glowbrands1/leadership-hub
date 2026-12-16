import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import { MeetingView } from "./MeetingView";
import type { EndFn } from "./_components/Conclude";
import type { SaveFn } from "./useMeetingSync";

const info = (key: string, name: string): MeetingInfo => ({ key, name, team: "Test team", cadence: "Mondays · 60 min", description: "" });
const initial = (): LoadedMeeting => ({ version: 1, updatedAt: null, doc: { weekEndings: [], scorecard: [], rocks: [], headlines: [], todos: [], issues: [], attendees: [], cascade: "", vto: {}, seats: [] } });
const save = () => vi.fn().mockResolvedValue({ ok: true, version: 2, updatedAt: "2026-11-01T00:00:00Z" }) as unknown as SaveFn;
const end = (() => Promise.resolve({ ok: true })) as unknown as EndFn;

function setup(props: Partial<React.ComponentProps<typeof MeetingView>> = {}, key = "leadership") {
  const user = userEvent.setup();
  render(<MeetingView info={info(key, "Test meeting")} initial={initial()} save={save()} end={end} viewer={{ id: "u1", label: "pat@example.com", name: "Pat" }} pollMs={0} today="2026-11-01" debounceMs={0} {...props} />);
  return user;
}

afterEach(() => {
  window.localStorage.clear();
});

describe("meeting header", () => {
  it("shows today's date and who usually leads before the meeting starts, then the live leader once it has", async () => {
    const user = setup({ dateLabel: "Sun, Nov 1" });
    // Changed on purpose 17 Dec 2026 (Pau): the minutes are the Leadership agenda's total (90), whatever the cadence says.
    expect(screen.getByText(/Sun, Nov 1 · Test team · Mondays · 90 min · Usually led by Curt Bowen/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start meeting" }));
    expect(screen.queryByText(/Usually led by/)).toBeNull();
    expect(screen.getByText("You're leading")).toBeInTheDocument();
  });
  it("uses the right usual leader for each meeting", () => {
    setup({}, "stc-dm");
    expect(screen.getByText(/Usually led by Madeline Patterson/)).toBeInTheDocument();
  });
  it("says who is signed in, with Sign out only when sign-in is on", () => {
    const { unmount } = render(<MeetingView info={info("leadership", "T")} initial={initial()} save={save()} end={end} viewer={{ id: "u1", label: "x", name: "Maddie" }} pollMs={0} today="2026-11-01" />);
    expect(screen.getByTestId("signed-in-as")).toHaveTextContent("Signed in as Maddie");
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    unmount();
    setup({ canSignOut: true, viewer: { id: "u1", label: "x", name: "Maddie" } });
    expect(within(screen.getByTestId("signed-in-as")).getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });
});

describe("section strip", () => {
  it("shows Section N of M with Back and Next (named for the neighbouring sections), and +5m only once the meeting is live", async () => {
    const user = setup();
    const strip = within(screen.getByRole("group", { name: "Section controls" }));
    expect(screen.getByTestId("section-position")).toHaveTextContent("Section 1 of 5");
    expect(screen.getByTestId("section-clock")).toHaveTextContent("00:00 / 05:00");
    expect(strip.queryByRole("button", { name: "Add 5 minutes to this section" })).toBeNull();
    expect(strip.getByRole("button", { name: /Back/ })).toBeDisabled();
    await user.click(strip.getByRole("button", { name: "Scorecard →" }));
    expect(screen.getByTestId("section-position")).toHaveTextContent("Section 2 of 5");
    expect(strip.getByRole("button", { name: "← Business Best" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Start meeting" }));
    expect(screen.getByRole("button", { name: "Add 5 minutes to this section" })).toBeInTheDocument();
  });
  it("has no strip on the reference tabs", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Business Plan" }));
    expect(screen.queryByRole("group", { name: "Section controls" })).toBeNull();
  });
});

describe("agenda panel", () => {
  it("starts at 0% progress", () => {
    setup();
    expect(screen.getByTestId("agenda-progress")).toHaveTextContent("0%");
    expect(screen.getByRole("progressbar", { name: "Agenda progress" })).toHaveAttribute("aria-valuenow", "0");
  });
  it("collapses and expands, remembered for this person in this browser (and not for someone else)", async () => {
    const user = setup();
    const agenda = () => within(screen.getByRole("region", { name: "Agenda" }));
    expect(agenda().getByText(/2 · Scorecard/)).toBeInTheDocument();
    await user.click(agenda().getByRole("button", { name: "Hide the agenda" }));
    expect(agenda().queryByText(/2 · Scorecard/)).toBeNull();
    expect(window.localStorage.getItem("l10-agenda-hidden:u1")).toBe("1");
    document.body.innerHTML = "";
    setup(); // a new visit, same person: still tucked away
    expect(agenda().queryByText(/2 · Scorecard/)).toBeNull();
    await user.click(agenda().getByRole("button", { name: "Show the agenda" }));
    expect(agenda().getByText(/2 · Scorecard/)).toBeInTheDocument();
    expect(window.localStorage.getItem("l10-agenda-hidden:u1")).toBe("0");
  });
  it("works when the browser refuses to store anything", async () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const user = setup();
    await user.click(screen.getByRole("button", { name: "Hide the agenda" }));
    expect(screen.getByRole("region", { name: "Agenda" })).toBeInTheDocument();
    spy.mockRestore();
  });
});
