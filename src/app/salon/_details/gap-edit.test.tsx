import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";
import type { SalonDataset } from "@/lib/salon/types";

const m = { updateRow: vi.fn(), addRow: vi.fn(), removeRow: vi.fn(), restoreRecord: vi.fn(), getHistory: vi.fn(), getRemovedRecords: vi.fn(), resolveDiscrepancy: vi.fn(), updateSetting: vi.fn(), restoreValue: vi.fn(), revertToSource: vi.fn() };
vi.mock("./actions", () => ({
  updateHvacUnit: vi.fn(),
  updateSalon: vi.fn(),
  addHvacUnit: vi.fn(),
  removeHvacUnit: vi.fn(),
  updateBed: vi.fn(),
  addBed: vi.fn(),
  removeBed: vi.fn(),
  updateRow: (...a: unknown[]) => m.updateRow(...a),
  addRow: (...a: unknown[]) => m.addRow(...a),
  removeRow: (...a: unknown[]) => m.removeRow(...a),
  restoreRecord: (...a: unknown[]) => m.restoreRecord(...a),
  restoreValue: (...a: unknown[]) => m.restoreValue(...a),
  revertToSource: (...a: unknown[]) => m.revertToSource(...a),
  getHistory: (...a: unknown[]) => m.getHistory(...a),
  getRemovedRecords: (...a: unknown[]) => m.getRemovedRecords(...a),
  resolveDiscrepancy: (...a: unknown[]) => m.resolveDiscrepancy(...a),
  updateSetting: (...a: unknown[]) => m.updateSetting(...a),
}));

const { SalonDetailsApp } = await import("./SalonDetailsApp");

const IMPORT = "Sheet says 4 × Beam but 3 rooms are listed.";
const HAND = "Call Marissa about the exit signs.";
const EDITOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function data(): SalonDataset {
  const d = makeFixture();
  d.SALONS["KS-TST"].gaps = [IMPORT, HAND];
  d.SALONS["KS-TST"].asOf = "Oct 1, 2026";
  d.gapctx = {
    settings: { stale_year: "2026" },
    notes: { "KS-TST": [{ id: "n1111111-1111-4111-8111-111111111111", text: "Typed note." }] },
    resolved: { "KS-TST": [{ id: "r1111111-1111-4111-8111-111111111111", gap: "An old finding.", note: "Fixed on site", by: EDITOR, at: "2026-10-30T15:00:00Z" }] },
    discrepancies: { "L-T1": { note: "Marissa confirmed", by: EDITOR, at: "2026-10-30T15:00:00Z" } },
  };
  const fresh = { version: 3, origin: "import" as const, updated_by: null, updated_at: null };
  d.meta = {
    manual_gap_notes: { "n1111111-1111-4111-8111-111111111111": fresh },
    gap_resolutions: { "r1111111-1111-4111-8111-111111111111": fresh },
    settings: { stale_year: { ...fresh, version: 2 }, computed_gaps: { ...fresh, version: 4 } },
    discrepancies: { "D-T1": fresh, "D-T2": fresh, "L-T1": fresh },
  } as unknown as SalonDataset["meta"];
  d.HUB.discrepancies.find((x) => x.id === "L-T1")!.status = "confirmed";
  return d;
}

async function openGaps(opts: { canEdit: boolean; isAdmin?: boolean }) {
  const user = userEvent.setup();
  render(<SalonDetailsApp data={data()} today={TODAY} canEdit={opts.canEdit} isAdmin={opts.isAdmin} names={{ [EDITOR]: "Edie Editor" }} />);
  await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
  await user.click(screen.getByRole("tab", { name: /Data Gaps/ }));
  if (opts.canEdit) await user.click(screen.getByTestId("edit-toggle"));
  return user;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  for (const f of Object.values(m)) f.mockReset();
  m.getHistory.mockResolvedValue({ ok: true, data: { entries: [], source: null } });
  m.getRemovedRecords.mockResolvedValue({ ok: true, data: [] });
});

describe("Data gaps (live list)", () => {
  it("everyone sees the live list: stored import findings, hand-written notes, typed notes; resolved ones are listed apart with who and why", async () => {
    await openGaps({ canEdit: false });
    const list = document.querySelector("ul.gaps")!;
    expect(within(list as HTMLElement).getByText(IMPORT)).toBeInTheDocument();
    expect(within(list as HTMLElement).getByText(HAND)).toBeInTheDocument();
    expect(within(list as HTMLElement).getByText("Typed note.")).toBeInTheDocument();
    expect(within(list as HTMLElement).queryByText("An old finding.")).toBeNull();
    const resolved = screen.getByTestId("gap-resolved-public");
    expect(resolved).toHaveTextContent("An old finding.");
    expect(resolved).toHaveTextContent("Resolved by Edie Editor");
    expect(resolved).toHaveTextContent("Fixed on site");
    expect(screen.queryByTestId("gap-editor")).toBeNull();
    expect(m.getRemovedRecords).not.toHaveBeenCalled();
  });

  it("the count in the tab follows the live list", async () => {
    await openGaps({ canEdit: false });
    const live = document.querySelectorAll("ul.gaps li").length;
    expect(screen.getByRole("tab", { name: /Data Gaps/ }).querySelector(".cnt")).toHaveTextContent(String(live));
  });

  it("Mark resolved needs a note, then sends the finding and the note", async () => {
    m.addRow.mockResolvedValue({ ok: true, version: 1 });
    const user = await openGaps({ canEdit: true });
    const item = screen.getByText(IMPORT).closest("li") as HTMLElement;
    await user.click(within(item).getByTestId("gap-resolve-open"));
    await user.click(within(item).getByTestId("gap-resolve-save"));
    expect(within(item).getByTestId("edit-error")).toHaveTextContent("note cannot be blank");
    expect(m.addRow).not.toHaveBeenCalled();
    await user.type(within(item).getByTestId("gap-resolve-note"), " Counted again ");
    await user.click(within(item).getByTestId("gap-resolve-save"));
    expect(m.addRow).toHaveBeenCalledWith({ kind: "gapResolution", code: "KS-TST", values: { gap: IMPORT, note: "Counted again" } });
  });

  it("computed gaps and typed notes get no Mark resolved button; hand-written source notes do", async () => {
    await openGaps({ canEdit: true });
    const list = document.querySelector("ul.gaps") as HTMLElement;
    expect(within(within(list).getByText("Typed note.").closest("li") as HTMLElement).queryByTestId("gap-resolve-open")).toBeNull();
    expect(within(within(list).getByText(HAND).closest("li") as HTMLElement).getByTestId("gap-resolve-open")).toBeInTheDocument();
  });

  it("Reopen removes the resolution with its version", async () => {
    m.removeRow.mockResolvedValue({ ok: true, version: 3 });
    const user = await openGaps({ canEdit: true });
    await user.click(screen.getByTestId("gap-reopen"));
    expect(m.removeRow).toHaveBeenCalledWith({ kind: "gapResolution", id: "r1111111-1111-4111-8111-111111111111", expectedVersion: 3 });
  });

  it("typed notes: add and edit", async () => {
    m.addRow.mockResolvedValue({ ok: true, version: 1 });
    m.updateRow.mockResolvedValue({ ok: true, version: 4 });
    const user = await openGaps({ canEdit: true });
    await user.click(screen.getByTestId("gapNote-add-open"));
    await user.type(screen.getByTestId("gapNote-add-text-input"), "Check the roof.");
    await user.click(screen.getByTestId("gapNote-add-save"));
    expect(m.addRow).toHaveBeenCalledWith({ kind: "gapNote", code: "KS-TST", values: { text: "Check the roof." } });
    const id = "n1111111-1111-4111-8111-111111111111";
    await user.click(screen.getByTestId(`gapNote-${id}-text-edit`));
    const input = screen.getByTestId(`gapNote-${id}-text-input`);
    await user.clear(input);
    await user.type(input, "Edited note.");
    await user.click(screen.getByTestId(`gapNote-${id}-text-save`));
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "gapNote", id, expectedVersion: 3, changes: { text: "Edited note." } });
  });

  it("a conflict while resolving shows the conflict message", async () => {
    m.addRow.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const user = await openGaps({ canEdit: true });
    const item = screen.getByText(HAND).closest("li") as HTMLElement;
    await user.click(within(item).getByTestId("gap-resolve-open"));
    await user.type(within(item).getByTestId("gap-resolve-note"), "ok");
    await user.click(within(item).getByTestId("gap-resolve-save"));
    expect(await within(item).findByTestId("conflict-message")).toBeInTheDocument();
  });
});

describe("Discrepancy register actions and the stale year", () => {
  async function openAll(opts: { canEdit: boolean; isAdmin?: boolean }) {
    const user = userEvent.setup();
    render(<SalonDetailsApp data={data()} today={TODAY} canEdit={opts.canEdit} isAdmin={opts.isAdmin} names={{ [EDITOR]: "Edie Editor" }} />);
    await user.click(screen.getByRole("tab", { name: "All Data Gaps" }));
    if (opts.canEdit) await user.click(screen.getByTestId("edit-toggle"));
    return user;
  }

  it("viewers see closed items apart, with the note, and no action buttons", async () => {
    await openAll({ canEdit: false });
    expect(screen.getByTestId("register-closed")).toHaveTextContent("Resolved · 1");
    expect(screen.getByTestId("register-L-T1-note")).toHaveTextContent("Confirmed (newer value) by Edie Editor");
    expect(screen.getByTestId("register-L-T1-note")).toHaveTextContent("Marissa confirmed");
    expect(screen.queryByTestId("register-D-T1-confirm_newer")).toBeNull();
    expect(screen.getByRole("heading", { name: /Awaiting confirmation · 4/ })).toBeInTheDocument();
  });

  it("Confirm newer needs a note and sends the item's version", async () => {
    m.resolveDiscrepancy.mockResolvedValue({ ok: true, version: 4 });
    const user = await openAll({ canEdit: true });
    await user.click(screen.getByTestId("register-D-T1-confirm_newer"));
    await user.click(screen.getByTestId("register-D-T1-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("note cannot be blank");
    expect(m.resolveDiscrepancy).not.toHaveBeenCalled();
    await user.type(screen.getByTestId("register-D-T1-note-input"), "Confirmed by phone");
    await user.click(screen.getByTestId("register-D-T1-save"));
    expect(m.resolveDiscrepancy).toHaveBeenCalledWith({ id: "D-T1", expectedVersion: 3, action: "confirm_newer", note: "Confirmed by phone" });
  });

  it("Keep original and Mark disputed are offered; an already disputed item cannot be marked again", async () => {
    m.resolveDiscrepancy.mockResolvedValue({ ok: true, version: 4 });
    const user = await openAll({ canEdit: true });
    expect(screen.getByTestId("register-D-T1-keep_original")).toBeInTheDocument();
    expect(screen.getByTestId("register-D-T1-mark_disputed")).toBeInTheDocument();
    expect(screen.queryByTestId("register-D-T2-mark_disputed")).toBeNull(); // D-T2 is already disputed
    await user.click(screen.getByTestId("register-D-T1-mark_disputed"));
    await user.type(screen.getByTestId("register-D-T1-note-input"), "Landlord disagrees");
    await user.click(screen.getByTestId("register-D-T1-save"));
    expect(m.resolveDiscrepancy).toHaveBeenCalledWith({ id: "D-T1", expectedVersion: 3, action: "mark_disputed", note: "Landlord disagrees" });
  });

  it("a closed item offers Reopen with a note", async () => {
    m.resolveDiscrepancy.mockResolvedValue({ ok: true, version: 4 });
    const user = await openAll({ canEdit: true });
    await user.click(screen.getByTestId("register-L-T1-reopen"));
    await user.type(screen.getByTestId("register-L-T1-note-input"), "Looking again");
    await user.click(screen.getByTestId("register-L-T1-save"));
    expect(m.resolveDiscrepancy).toHaveBeenCalledWith({ id: "L-T1", expectedVersion: 3, action: "reopen", note: "Looking again" });
  });

  it("a conflict on a register action shows the conflict message", async () => {
    m.resolveDiscrepancy.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const user = await openAll({ canEdit: true });
    await user.click(screen.getByTestId("register-D-T1-keep_original"));
    await user.type(screen.getByTestId("register-D-T1-note-input"), "x");
    await user.click(screen.getByTestId("register-D-T1-save"));
    expect(await screen.findByTestId("conflict-message")).toBeInTheDocument();
  });

  it("the stale year setting is for administrators only", async () => {
    await openAll({ canEdit: true, isAdmin: false });
    expect(screen.queryByTestId("stale-year-setting")).toBeNull();
  });

  it("the rule-based gaps switch is for administrators only and defaults to Off", async () => {
    await openAll({ canEdit: true, isAdmin: false });
    expect(screen.queryByTestId("computed-gaps-setting")).toBeNull();
  });

  it("an administrator turns rule-based gaps on, with the setting's version", async () => {
    m.updateSetting.mockResolvedValue({ ok: true, version: 5 });
    const user = await openAll({ canEdit: true, isAdmin: true });
    expect(screen.getByTestId("computed-gaps-setting")).toHaveTextContent("Off");
    await user.click(screen.getByTestId("setting-computed_gaps-value-edit"));
    await user.selectOptions(screen.getByTestId("setting-computed_gaps-value-input"), "on");
    await user.click(screen.getByTestId("setting-computed_gaps-value-save"));
    await waitFor(() => expect(m.updateSetting).toHaveBeenCalledWith({ key: "computed_gaps", expectedVersion: 4, value: "on" }));
  });

  it("an administrator changes the stale year, checked as a year, with the setting's version", async () => {
    m.updateSetting.mockResolvedValue({ ok: true, version: 3 });
    const user = await openAll({ canEdit: true, isAdmin: true });
    await user.click(screen.getByTestId("setting-stale_year-value-edit"));
    const input = screen.getByTestId("setting-stale_year-value-input");
    await user.clear(input);
    await user.type(input, "abcd");
    await user.click(screen.getByTestId("setting-stale_year-value-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("stale_year must be a year like 2026");
    await user.clear(input);
    await user.type(input, "2027");
    await user.click(screen.getByTestId("setting-stale_year-value-save"));
    await waitFor(() => expect(m.updateSetting).toHaveBeenCalledWith({ key: "stale_year", expectedVersion: 2, value: "2027" }));
  });
});
