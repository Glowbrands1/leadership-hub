import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EXAMPLE_EXPORT } from "@/lib/tracker/example.test-data";
import { readTrackerV2, type TrackerV2 } from "@/lib/tracker/v2";
import { TrackerView, type SaveTrackerFn } from "./TrackerView";

// Synthetic data only ("Example …").
const doc = readTrackerV2(EXAMPLE_EXPORT);

beforeEach(() => {
  try {
    window.localStorage.clear();
  } catch {
    /* none */
  }
});

function show(over: Partial<Parameters<typeof TrackerView>[0]> = {}) {
  const save = vi.fn<SaveTrackerFn>(async () => ({ ok: true, version: 4, updatedAt: "2026-11-02T10:00:00Z" }));
  render(<TrackerView initial={{ version: 3, updatedAt: null, doc: doc as unknown as Record<string, unknown> }} canEdit save={save} today="2026-11-02" {...over} />);
  return { save, user: userEvent.setup() };
}

describe("TrackerView: Overview", () => {
  it("shows the current quarter with its meeting date, this year's measurables, the quarter's rock score, the goals and long-term issues", () => {
    show();
    expect(screen.getByTestId("overview-quarter")).toHaveTextContent("Q3 2026");
    expect(screen.getByText(/Quarterly meeting 10\/1\/26/)).toBeInTheDocument();
    const rev = within(screen.getAllByTestId("overview-measurable")[0]);
    expect(rev.getByText("$0.6M YTD Q2")).toBeInTheDocument();
    expect(rev.getByText("50%")).toBeInTheDocument();
    expect(screen.getByTestId("overview-rock-score")).toHaveTextContent("1/3 (33%)");
    expect(screen.getByRole("region", { name: "Goals for 2026" })).toHaveTextContent("Example goal");
    expect(screen.getByTestId("overview-issues")).toHaveTextContent("1 open · 0 closed");
  });

  it("the quarter picker changes the quarter (and is shared with Rocks)", async () => {
    const { user } = show();
    await user.selectOptions(screen.getByRole("combobox", { name: "Quarter" }), "2026-Q2");
    expect(screen.getByTestId("overview-quarter")).toHaveTextContent("Q2 2026");
    expect(screen.getByTestId("overview-rock-score")).toHaveTextContent("1/1 (100%)");
    await user.click(screen.getByRole("tab", { name: "Rocks" }));
    expect(screen.getByTestId("rock-score")).toHaveTextContent("Score 1/1 (100%)");
  });
});

describe("TrackerView: Rocks", () => {
  it("company rocks first, then each owner, each with status chips and the quarter's score", async () => {
    const { user } = show();
    await user.click(screen.getByRole("tab", { name: "Rocks" }));
    expect(screen.getAllByTestId("rock-group").map((g) => within(g).getByRole("heading").textContent)).toEqual(["Company Rocks", "Pat Example"]);
    expect(screen.getByTestId("rock-score")).toHaveTextContent("Score 1/3 (33%)");
    const pat = within(screen.getAllByTestId("rock-group")[1]);
    expect(pat.getAllByTestId("rock-row").map((r) => r.textContent)).toEqual([expect.stringContaining("Example rock A"), expect.stringContaining("Example rock B")]);
    expect(pat.getByText("Not started")).toBeInTheDocument();
    expect(pat.getByText("Off track")).toBeInTheDocument();
  });
});

describe("TrackerView: Annual goals", () => {
  it("the year's measurables like the tracker app (latest quarter, % of goal, bar) plus a computed pace column; goals with check-ins", async () => {
    const { user } = show();
    await user.click(screen.getByRole("tab", { name: "Annual goals" }));
    const table = screen.getByRole("table", { name: "2026 measurables by quarter" });
    // The current quarter's column is marked.
    expect(within(table).getByRole("columnheader", { name: "Q3" })).toHaveAttribute("aria-current", "true");
    const rev = within(screen.getAllByTestId("year-measurable")[0]);
    expect(rev.getByText("$0.6M YTD")).toBeInTheDocument();
    expect(rev.getByText("50%")).toBeInTheDocument();
    expect(rev.getByText("On pace")).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: /Pace \(computed\)/ })).toBeInTheDocument();
    const goal = within(screen.getByTestId("goal"));
    expect(goal.getByText("Example goal")).toBeInTheDocument();
    expect(goal.getByText("ok")).toBeInTheDocument(); // the Q1 check-in note
  });
});

describe("TrackerView: editing (hub admins)", () => {
  it("people who cannot edit get no Edit or Import; an empty tracker says how it gets filled", () => {
    show({ canEdit: false, initial: { version: 0, updatedAt: null, doc: {} } });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Import/ })).toBeNull();
    expect(screen.getByText(/Nothing tracked yet/)).toBeInTheDocument();
  });

  it("an admin changes a rock's status, adds a rock and a check-in, and saves once on top of the version they loaded", async () => {
    const { save, user } = show();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("tab", { name: "Rocks" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Status of Example rock B" }), "done");
    await user.click(screen.getByRole("button", { name: "Add a rock for Pat Example" }));
    const fresh = screen.getAllByRole("textbox", { name: "Rock" }).find((i) => (i as HTMLInputElement).value === "")!;
    await user.type(fresh, "Example new rock");
    await user.click(screen.getByRole("tab", { name: "Annual goals" }));
    const addQ2 = within(screen.getByTestId("goal")).getAllByRole("button", { name: "Add check-in" })[0];
    await user.click(addQ2);
    await user.type(screen.getByRole("textbox", { name: "Goal 1 Q2 note" }), "Example progress");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledTimes(1);
    const [version, saved] = save.mock.calls[0] as unknown as [number, TrackerV2];
    expect(version).toBe(3);
    expect(saved.rocks.find((r) => r.title === "Example rock B")?.status).toBe("done");
    expect(saved.rocks.find((r) => r.title === "Example new rock")).toMatchObject({ owner: "Pat Example", quarter: "2026-Q3", company: false, status: "hold" });
    expect(saved.goals[0].checkins["2026-Q2"]).toEqual({ status: "on", note: "Example progress" });
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
  });

  // Changed on purpose (24 Nov 2026): a save that finds a newer version used to stop and ask "Load their version / Save
  // mine on top" (either one drops someone's work). Now both are merged and saved on top straight away; see "two people
  // editing at once" below. Asking remains only when the record keeps changing under every retry (next test).
  it("a stale save merges with the newer version and saves on top of it", async () => {
    const latest = { version: 5, updatedAt: null, doc: { ...EXAMPLE_EXPORT, rocks: [] } };
    const save = vi.fn<SaveTrackerFn>().mockResolvedValueOnce({ ok: false, kind: "stale", latest }).mockResolvedValueOnce({ ok: true, version: 6, updatedAt: "" });
    const { user } = show({ save });
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(save.mock.calls[1][0]).toBe(5);
    // Nothing was changed here, so their version (no rocks) is what is saved: their work is never undone.
    expect((save.mock.calls[1][1] as unknown as TrackerV2).rocks).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("if the record keeps changing on every retry, the edits are kept and it asks", async () => {
    const latest = { version: 5, updatedAt: null, doc: { ...EXAMPLE_EXPORT, rocks: [] } };
    const save = vi.fn<SaveTrackerFn>(async () => ({ ok: false, kind: "stale", latest }));
    const { user } = show({ save });
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your edits are still here");
    expect(save).toHaveBeenCalledTimes(5);
  });
});

describe("TrackerView: two people editing at once", () => {
  function sharedRecord() {
    const rec = { version: 3, doc: doc as unknown as Record<string, unknown> };
    const save = vi.fn<SaveTrackerFn>(async (expected, next) => {
      if (expected !== rec.version) return { ok: false, kind: "stale", latest: { version: rec.version, updatedAt: null, doc: rec.doc } };
      rec.version += 1;
      rec.doc = JSON.parse(JSON.stringify(next));
      return { ok: true, version: rec.version, updatedAt: "" };
    });
    return { rec, save };
  }
  const issue = doc.issues[0].text;

  it("both people's changes are saved, with no warning, when they changed different things", async () => {
    const shared = sharedRecord();
    const user = userEvent.setup();
    const screens = [0, 1].map(() => within(render(<TrackerView initial={{ version: 3, updatedAt: null, doc: shared.rec.doc }} canEdit save={shared.save} today="2026-11-02" />).container));
    for (const w of screens) {
      await user.click(w.getByRole("tab", { name: "Long-term issues" }));
      await user.click(w.getByRole("button", { name: "Edit" }));
    }
    fireEvent.change(screens[0].getByLabelText(`Notes on ${issue}`), { target: { value: "Notes from the first person" } });
    fireEvent.change(screens[1].getByLabelText(`Owner of ${issue}`), { target: { value: "Second Person" } });
    await user.click(screens[0].getByRole("button", { name: "Save" }));
    await user.click(screens[1].getByRole("button", { name: "Save" }));
    expect(await screens[1].findByText(/^Saved/)).toBeInTheDocument();
    expect(screens[1].queryByRole("alert")).toBeNull();
    const saved = readTrackerV2(shared.rec.doc).issues.find((x) => x.text === issue)!;
    expect(saved.notes).toBe("Notes from the first person");
    expect(saved.owner).toBe("Second Person");
  });

  it("where both changed the very same thing, the later save is kept and says so; everything else of both is kept", async () => {
    const shared = sharedRecord();
    const user = userEvent.setup();
    const screens = [0, 1].map(() => within(render(<TrackerView initial={{ version: 3, updatedAt: null, doc: shared.rec.doc }} canEdit save={shared.save} today="2026-11-02" />).container));
    for (const w of screens) {
      await user.click(w.getByRole("tab", { name: "Long-term issues" }));
      await user.click(w.getByRole("button", { name: "Edit" }));
    }
    fireEvent.change(screens[0].getByLabelText(`Notes on ${issue}`), { target: { value: "First person's notes" } });
    fireEvent.change(screens[0].getByLabelText(`Owner of ${issue}`), { target: { value: "First Owner" } });
    fireEvent.change(screens[1].getByLabelText(`Notes on ${issue}`), { target: { value: "Second person's notes" } });
    await user.click(screens[0].getByRole("button", { name: "Save" }));
    await user.click(screens[1].getByRole("button", { name: "Save" }));
    expect(await screens[1].findByText(/both sets of changes are saved/i)).toBeInTheDocument();
    const saved = readTrackerV2(shared.rec.doc).issues.find((x) => x.text === issue)!;
    expect(saved.notes).toBe("Second person's notes");
    expect(saved.owner).toBe("First Owner");
  });
});

describe("TrackerView: import", () => {
  it("reads the export in the browser, previews the counts, and replaces the tracker in one save", async () => {
    const save = vi.fn<SaveTrackerFn>(async () => ({ ok: true, version: 4, updatedAt: "" }));
    const { user } = show({ save, initial: { version: 3, updatedAt: null, doc: {} } });
    await user.click(screen.getByRole("button", { name: "Import from Quarterly Tracker export" }));
    const file = new File([JSON.stringify(EXAMPLE_EXPORT)], "export.json", { type: "application/json" });
    fireEvent.change(screen.getByLabelText("The export file (.json)"), { target: { files: [file] } });
    const preview = await screen.findByTestId("import-preview");
    expect(within(preview).getByText("Rocks").nextSibling).toHaveTextContent("4");
    expect(preview).toHaveTextContent("1 of 5 rocks could not be read");
    expect(preview).toHaveTextContent("This replaces everything in the tracker. The current version (3) stays in History");
    expect(preview).toHaveTextContent(/business-plan part/);
    await user.click(screen.getByRole("button", { name: "Replace the tracker with this file" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toBe(3);
    expect((save.mock.calls[0][1] as unknown as TrackerV2).rocks).toHaveLength(4);
    expect(await screen.findByText(/Imported\. The previous version is in History/)).toBeInTheDocument();
    expect(screen.getByTestId("overview-rock-score")).toHaveTextContent("1/3 (33%)");
  });

  it("a file that is not an export is refused with a plain message", async () => {
    const { save, user } = show();
    await user.click(screen.getByRole("button", { name: "Import from Quarterly Tracker export" }));
    fireEvent.change(screen.getByLabelText("The export file (.json)"), { target: { files: [new File(["not json"], "x.json")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be read as JSON");
    expect(screen.getByRole("button", { name: "Replace the tracker with this file" })).toBeDisabled();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("TrackerView: Team health and old versions", () => {
  it("Team health: the five competencies with what they mean, the pulse's score and %, all its behaviours, where to focus, the trend", async () => {
    const { user } = show();
    await user.click(screen.getByRole("tab", { name: "Team health" }));
    const trust = within(screen.getByRole("region", { name: "Trust" }));
    expect(trust.getByText(/admitting mistakes, asking for help/)).toBeInTheDocument();
    expect(trust.getByText("76%")).toBeInTheDocument();
    expect(screen.getByTestId("pulse-overall")).toHaveTextContent("72%");
    expect(screen.getByTestId("behavior")).toHaveTextContent("Example behaviour");
    expect(screen.getByTestId("focus")).toHaveTextContent("Example behaviour · Trust · Pat Example");
    expect(screen.getAllByTestId("trend-row")).toHaveLength(1);
  });

  it("an admin adds a pulse with a score and a behaviour, then saves", async () => {
    const { save, user } = show();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("tab", { name: "Team health" }));
    await user.click(screen.getByRole("button", { name: "Add a pulse" }));
    await user.type(screen.getByRole("textbox", { name: "Trust score" }), "4.1");
    await user.click(screen.getByRole("button", { name: "Add a behaviour" }));
    await user.type(screen.getByLabelText("Behaviour"), "Example new behaviour");
    await user.type(screen.getByRole("textbox", { name: "Score of Example new behaviour" }), "3");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const saved = save.mock.calls[0][1] as unknown as TrackerV2;
    const added = saved.teamhealth.find((p) => p.date === "2026-11-02")!;
    expect(added.scores.trust).toBe(4.1);
    expect(added.behaviors[0]).toMatchObject({ text: "Example new behaviour", score: 3, comp: "trust", n: 1 });
  });

  it("a read-only old version has no Edit, Import or History", () => {
    show({ readOnly: true, canEdit: false });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Import/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "History" })).toBeNull();
  });
});

describe("TrackerView: 3-year plan", () => {
  it("revenue by the future date, measurables with % of target, the glide path verdict, and what it looks like", async () => {
    const { user } = show();
    await user.click(screen.getByRole("tab", { name: "3-year plan" }));
    expect(screen.getByTestId("three-year-statement")).toHaveTextContent("$3M by Dec 31, 2028");
    const m = within(screen.getByTestId("plan-measurable"));
    expect(m.getByText("(53%)")).toBeInTheDocument(); // 21 of 40
    expect(m.getByText("9/30/26")).toBeInTheDocument();
    const glide = screen.getByRole("table", { name: "Glide path" });
    expect(within(glide).getByRole("columnheader", { name: "2026" })).toHaveAttribute("aria-current", "true");
    const row = within(screen.getByTestId("glide-row"));
    expect(row.getByText("ahead by 1")).toBeInTheDocument();
    expect(row.getByText("now 21")).toBeInTheDocument();
    expect(within(screen.getByTestId("looks-like")).getByText("In motion")).toBeInTheDocument();
  });

  it("an admin edits the picture and a statement's status, then saves", async () => {
    const { save, user } = show();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("tab", { name: "3-year plan" }));
    await user.clear(screen.getByLabelText("Revenue"));
    await user.type(screen.getByLabelText("Revenue"), "$4M");
    await user.selectOptions(screen.getByRole("combobox", { name: "Status of Example picture" }), "done");
    await user.click(screen.getByRole("button", { name: "Add a statement" }));
    await user.type(screen.getAllByRole("textbox", { name: "Statement" }).at(-1)!, "Example new picture");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const saved = save.mock.calls[0][1] as unknown as TrackerV2;
    expect(saved.plan.threeyear.revenue).toBe("$4M");
    expect(saved.plan.threeyear.looksLike.map((l) => [l.text, l.status])).toEqual([
      ["Example picture", "done"],
      ["Example new picture", "hold"],
    ]);
  });
});

describe("TrackerView: long-term issues", () => {
  it("open and closed issues; an admin adds, closes and reopens", async () => {
    const { save, user } = show();
    await user.click(screen.getByRole("tab", { name: "Long-term issues" }));
    expect(within(screen.getByTestId("issue-open")).getByText("Example long-term issue")).toBeInTheDocument();
    expect(screen.getByTestId("issue-open")).toHaveTextContent("Sam Sample · 2026-Q3 · added 8/1/26");
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Add an issue" }));
    await user.type(screen.getAllByRole("textbox", { name: "Issue" })[0], "Example new issue");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const saved = save.mock.calls[0][1] as unknown as TrackerV2;
    expect(saved.issues.map((i) => [i.text, i.status, i.quarter, i.added])).toEqual([
      ["Example new issue", "open", "2026-Q3", "2026-11-02"],
      ["Example long-term issue", "closed", "2026-Q3", "2026-08-01"],
    ]);
    expect(await screen.findByTestId("issue-closed")).toHaveTextContent("Example long-term issue");
  });
});

describe("TrackerView: Reference", () => {
  const plan = {
    vision: "Example vision",
    purpose: "Example mission",
    niche: "Example niche",
    revised: "2026-01-15",
    coreValues: [{ id: "v1", name: "Example value", desc: "What it means" }],
    brands: [{ id: "b1", brand: "Example Brand", target: "Example people", differentiators: ["One", "Two", "", ""], process: "Example process", guarantee: "Example guarantee" }],
  };

  it("vision, mission, niche and values from the Business Plan; brands; flywheels, S.W.O.T.T. and key people from the tracker", async () => {
    const { user } = show({ plan });
    await user.click(screen.getByRole("tab", { name: "Reference" }));
    expect(screen.getByText(/revised 1\/15\/26/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Vision" })).toHaveTextContent("Example vision");
    expect(screen.getByRole("region", { name: "Mission" })).toHaveTextContent("Example mission");
    expect(screen.getByTestId("core-value")).toHaveTextContent("1Example valueWhat it means");
    const brand = within(screen.getByTestId("brand"));
    expect(brand.getByText("Example people")).toBeInTheDocument();
    expect(brand.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["One", "Two"]);
    expect(screen.getByTestId("flywheel")).toHaveTextContent("Attract");
    expect(screen.getAllByTestId("swott")[0]).toHaveTextContent("Example strength");
    expect(within(screen.getByTestId("person")).getByText("Pat Example")).toBeInTheDocument();
    // The supporting pieces: jump chips, the flywheel donut, the two people charts, S.W.O.T.T. quadrants.
    expect(screen.getByRole("navigation", { name: "Jump to" })).toHaveTextContent("FlywheelsSWOTTKey people");
    expect(screen.getByTestId("flywheel-donut")).toBeInTheDocument();
    expect(screen.getByTestId("team-assessment-chart")).toBeInTheDocument();
    expect(screen.getByTestId("nine-box-chart")).toBeInTheDocument();
    expect(screen.getAllByTestId("swott").map((q) => q.getAttribute("aria-label"))).toEqual(["Strengths", "Weaknesses", "Opportunities", "Threats"]);
    // Admins are sent to the Business Plan page to edit those fields.
    expect(screen.getByRole("link", { name: "Edit on the Business Plan page" })).toHaveAttribute("href", "/business-plan");
    // The cascade cards switch tabs.
    await user.click(screen.getByRole("button", { name: /3-year plan/ }));
    expect(screen.getByRole("tab", { name: "3-year plan" })).toHaveAttribute("aria-selected", "true");
  });

  it("an admin edits a flywheel stage, the S.W.O.T.T. and a person's score, then saves", async () => {
    const { save, user } = show({ plan });
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("tab", { name: "Reference" }));
    await user.clear(screen.getByRole("textbox", { name: "Stage 1 of Example Brand" }));
    await user.type(screen.getByRole("textbox", { name: "Stage 1 of Example Brand" }), "Example stage");
    await user.type(screen.getByRole("textbox", { name: "Threats, one per line" }), "Example threat");
    await user.clear(screen.getByRole("textbox", { name: "Performance / fit of Pat Example" }));
    await user.type(screen.getByRole("textbox", { name: "Performance / fit of Pat Example" }), "3");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const saved = save.mock.calls[0][1] as unknown as TrackerV2;
    expect(saved.plan.reference.flywheels[0].stages[0].name).toBe("Example stage");
    expect(saved.plan.reference.swott.threats).toEqual(["Example threat"]);
    expect(saved.plan.reference.people[0].perf).toBe(3);
  });

  it("without access to the Leadership L10, the business-plan fields say so", async () => {
    const { user } = show({ plan: null, canEdit: false });
    await user.click(screen.getByRole("tab", { name: "Reference" }));
    expect(screen.getByText(/The Business Plan is not available to you/)).toBeInTheDocument();
  });
});

describe("TrackerView: import, Business Plan step", () => {
  it("after the tracker import, the business-plan part is offered separately and saved only when the admin says so", async () => {
    const save = vi.fn<SaveTrackerFn>(async () => ({ ok: true, version: 4, updatedAt: "" }));
    const importCore = vi.fn(async () => ({ ok: true as const, changed: ["Vision"] }));
    const { user } = show({ save, importCore });
    await user.click(screen.getByRole("button", { name: "Import from Quarterly Tracker export" }));
    fireEvent.change(screen.getByLabelText("The export file (.json)"), { target: { files: [new File([JSON.stringify(EXAMPLE_EXPORT)], "export.json")] } });
    await screen.findByTestId("import-preview");
    await user.click(screen.getByRole("button", { name: "Replace the tracker with this file" }));
    const step = await screen.findByTestId("core-step");
    expect(step).toHaveTextContent("The tracker was imported.");
    expect(step).toHaveTextContent("Vision");
    expect(importCore).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Update the Business Plan" }));
    expect(importCore).toHaveBeenCalledWith({ vision: "Example vision" });
    expect(await screen.findByText(/Updated on the Business Plan: Vision/)).toBeInTheDocument();
  });

  it("Skip leaves the Business Plan alone", async () => {
    const importCore = vi.fn();
    const { user } = show({ importCore });
    await user.click(screen.getByRole("button", { name: "Import from Quarterly Tracker export" }));
    fireEvent.change(screen.getByLabelText("The export file (.json)"), { target: { files: [new File([JSON.stringify(EXAMPLE_EXPORT)], "export.json")] } });
    await screen.findByTestId("import-preview");
    await user.click(screen.getByRole("button", { name: "Replace the tracker with this file" }));
    await user.click(await screen.findByRole("button", { name: "Skip" }));
    expect(importCore).not.toHaveBeenCalled();
  });
});
