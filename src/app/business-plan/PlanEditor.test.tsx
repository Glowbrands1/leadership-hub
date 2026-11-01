import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { LoadedMeeting } from "@/lib/meetings/types";
import type { SaveFn } from "@/app/meetings/useMeetingSync";
import { PlanEditor } from "./PlanEditor";

// Synthetic data only.
const doc = () => ({
  weekEndings: [], scorecard: [], headlines: [], todos: [], issues: [], attendees: [], cascade: "", seats: [],
  rocks: [{ id: "k1", title: "Sample company rock", owner: "Company", status: "on-track", milestones: [] }],
  vto: { purpose: "Sample purpose", threeYear: [{ id: "a", text: "Sample goal" }] },
  timer: { keptKey: 1 },
  extraKeptKey: { a: 1 },
});
const initial = (): LoadedMeeting => ({ version: 7, updatedAt: null, doc: doc() });
const asSave = (fn: unknown) => fn as SaveFn;

function setup(save = vi.fn().mockResolvedValue({ ok: true, version: 8, updatedAt: "2026-11-01T00:00:00Z" })) {
  const user = userEvent.setup();
  render(<PlanEditor meetingKey="leadership" meetingName="Leadership L10" initial={initial()} save={asSave(save)} load={vi.fn()} today="2026-11-01" debounceMs={0} pollMs={0} />);
  return { user, save };
}

describe("PlanEditor (/business-plan)", () => {
  it("shows the Leadership meeting's plan, with Export PDF and a link back to the meeting, and saves nothing on open", async () => {
    const { save } = setup();
    expect(screen.getByRole("heading", { level: 1, name: "Business Plan" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("Sample purpose")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export PDF" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open the Leadership L10/ })).toHaveAttribute("href", "/meetings/leadership");
    expect(within(screen.getByRole("region", { name: "Quarterly Rocks: Company" })).getByText("Sample company rock")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(save).not.toHaveBeenCalled();
  });

  it("saves an edit with the version it was loaded at and keeps everything else in the document", async () => {
    const { user, save } = setup();
    await user.type(screen.getByDisplayValue("Sample purpose"), " edited");
    await waitFor(() => expect(save).toHaveBeenCalled());
    const [key, version] = save.mock.calls[0];
    expect(key).toBe("leadership");
    expect(version).toBe(7); // the first save names the version the page was loaded at; later ones follow on
    const sent = save.mock.calls.at(-1)![2];
    expect(sent).toMatchObject({ vto: { purpose: "Sample purpose edited", threeYear: [{ id: "a", text: "Sample goal" }] }, timer: { keptKey: 1 }, extraKeptKey: { a: 1 } });
    await waitFor(() => expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "saved"));
  });

  it("says plainly when a save did not go through", async () => {
    const { user } = setup(vi.fn().mockResolvedValue({ ok: false, kind: "unavailable", message: "The meetings database is not connected." }));
    await user.type(screen.getByDisplayValue("Sample purpose"), "x");
    await waitFor(() => expect(screen.getByTestId("save-status")).toHaveAttribute("data-status", "failed"));
    expect(screen.getByTestId("save-status")).toHaveTextContent(/Not saved/);
  });
});
