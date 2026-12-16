import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { agendaFor, MEETING_KEYS } from "@/lib/meetings/config";
import type { LoadedMeeting } from "@/lib/meetings/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { LoadFn, SaveFn } from "./useMeetingSync";

// Pau, 17 Dec 2026, about Madeline's reports ("stuck in an auto-end meeting message"; "if i click end and save, it
// refreshes to this same notification"): "i dont want that to happen to our newly added meetings". Every meeting, so a
// new one is covered the day it is added. Synthetic data only.
const doc = (extra: Record<string, unknown> = {}) => ({ weekEndings: [], scorecard: [], rocks: [], headlines: [], todos: [], issues: [], attendees: [], cascade: "", ...extra });
const loaded = (version: number, d = doc()): LoadedMeeting => ({ version, updatedAt: null, doc: d });
const info = (key: string) => ({ key, name: "Test meeting", team: "T", cadence: "Weekly · 60 min", description: "" });
const steps = () => within(screen.getByRole("region", { name: "Agenda" })).getAllByRole("button").filter((b) => /^\d+ · /.test(b.textContent ?? ""));
const viewer = { id: "u1", label: "pat@example.com" };

describe.each([...MEETING_KEYS])("%s", (key) => {
  it("ends, resumes (same meeting), ends again and closes, with the page usable under the message", async () => {
    const user = userEvent.setup();
    let v = 1;
    const save = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ ok: true, version: ++v, updatedAt: "2026-11-01T00:00:00Z" }));
    const end = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ ok: true, created: true }));
    const timer = () => (save.mock.calls.at(-1)![2] as { timer: Record<string, unknown> }).timer;
    render(<MeetingView info={info(key)} initial={loaded(1)} save={save as unknown as SaveFn} end={end as unknown as EndFn} viewer={viewer} pollMs={0} debounceMs={0} today="2026-11-01" />);
    await user.click(screen.getByRole("button", { name: "Start meeting" }));
    await waitFor(() => expect(timer()).toMatchObject({ running: true, leaderView: agendaFor(key)[0].key }));
    const session = timer().sessionId;
    await user.click(steps().at(-1)!);
    await user.click(screen.getAllByRole("button", { name: "End meeting & save recap" })[0]);
    const card = async () => within(await screen.findByRole("region", { name: "Meeting over" }));
    expect((await card()).getAllByRole("button").map((b) => b.textContent)).toEqual(["Resume this meeting", "End meeting & save recap", "Close", "Start a new meeting"]);
    expect(steps()).toHaveLength(agendaFor(key).length);
    await user.click((await card()).getByRole("button", { name: "Resume this meeting" }));
    await waitFor(() => expect(timer()).toMatchObject({ running: true, ended: false, sessionId: session }));
    await user.click(screen.getAllByRole("button", { name: "End meeting & save recap" })[0]);
    await waitFor(() => expect(end).toHaveBeenCalledTimes(2));
    expect(end.mock.calls.every((c) => (c[1] as { sessionId: string }).sessionId === session)).toBe(true);
    await user.click((await card()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(timer()).toMatchObject({ started: false, ended: false }));
    expect(screen.queryByRole("region", { name: "Meeting over" })).toBeNull();
  });

  it("when the leader starts, everyone else's screen goes to the first section", async () => {
    const user = userEvent.setup();
    const load = vi.fn().mockResolvedValue({ ok: false });
    render(<MeetingView info={info(key)} initial={loaded(1)} save={vi.fn() as unknown as SaveFn} end={vi.fn() as unknown as EndFn} load={load as unknown as LoadFn} viewer={viewer} pollMs={20} today="2026-11-01" />);
    await user.click(steps().at(-1)!);
    const timer = { started: true, running: true, ended: false, startedAt: Date.now(), accum: 0, sessionId: "S", leader: "other", leaderLabel: "o", leaderView: agendaFor(key)[0].key };
    load.mockResolvedValue({ ok: true, loaded: loaded(9, doc({ timer })) });
    await waitFor(() => expect(steps()[0]).toHaveAttribute("aria-current", "step"));
  });
});

it("someone taken off a meeting is not in its owner list or its ratings", async () => {
  const user = userEvent.setup();
  render(<MeetingView info={info("crunch")} initial={loaded(1)} removed={["DJ Wade"]} save={vi.fn() as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={viewer} pollMs={0} today="2026-11-01" />);
  for (const i of [1, 4]) {
    await user.click(steps()[i]);
    expect(document.body.textContent).toContain("Marissa Lempka");
    expect(document.body.textContent).not.toContain("DJ Wade");
  }
});
