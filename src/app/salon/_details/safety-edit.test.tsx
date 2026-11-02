import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";
import type { SalonDataset } from "@/lib/salon/types";

const m = { updateRow: vi.fn(), addRow: vi.fn(), removeRow: vi.fn(), restoreRecord: vi.fn(), getHistory: vi.fn(), getRemovedRecords: vi.fn(), restoreValue: vi.fn(), revertToSource: vi.fn() };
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
}));

const { SalonDetailsApp } = await import("./SalonDetailsApp");

const FX = "f1111111-1111-4111-8111-111111111111";
const DR = "d1111111-1111-4111-8111-111111111111";
const LG1 = "e1111111-1111-4111-8111-111111111111";
const LG2 = "e2222222-2222-4222-8222-222222222222";

function data(): SalonDataset {
  const d = makeFixture();
  d.ids = { fixtures: { "KS-TST": [FX] }, doors: { "KS-TST": [DR] }, legend_items: { "KS-TST": [LG1, LG2] } };
  const fresh = { version: 3, origin: "import" as const, updated_by: null, updated_at: null };
  d.meta = { fixtures: { [FX]: fresh }, doors: { [DR]: fresh }, legend_items: { [LG1]: fresh, [LG2]: fresh } } as unknown as SalonDataset["meta"];
  return d;
}

async function open(canEdit: boolean, salon = "KS-TST") {
  const user = userEvent.setup();
  render(<SalonDetailsApp data={data()} today={TODAY} canEdit={canEdit} />);
  await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, salon);
  await user.click(screen.getByRole("tab", { name: "Safety & Systems" }));
  if (canEdit) await user.click(screen.getByTestId("edit-toggle"));
  return user;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  for (const f of Object.values(m)) f.mockReset();
  m.getHistory.mockResolvedValue({ ok: true, data: { entries: [], source: null } });
  m.getRemovedRecords.mockResolvedValue({ ok: true, data: [] });
});

describe("Safety & Systems editing", () => {
  it("viewers get no editors and make no history calls", async () => {
    await open(false);
    expect(screen.queryByTestId("safety-editor")).toBeNull();
    expect(m.getRemovedRecords).not.toHaveBeenCalled();
  });

  it("saves a fixture position with its kind, id and version", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 4 });
    const user = await open(true);
    await user.click(screen.getByTestId(`fixture-${FX}-x-edit`));
    const input = screen.getByTestId(`fixture-${FX}-x-input`);
    await user.clear(input);
    await user.type(input, "51.5");
    await user.click(screen.getByTestId(`fixture-${FX}-x-save`));
    await waitFor(() => expect(screen.queryByTestId(`fixture-${FX}-x-input`)).toBeNull());
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "fixture", id: FX, expectedVersion: 3, changes: { x: 51.5 } });
  });

  it("refuses a coordinate outside the limits in the browser, with the database's words", async () => {
    const user = await open(true);
    await user.click(screen.getByTestId(`door-${DR}-w-edit`));
    const input = screen.getByTestId(`door-${DR}-w-input`);
    await user.clear(input);
    await user.type(input, "0");
    await user.click(screen.getByTestId(`door-${DR}-w-save`));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("w must be a number between 1 and 5000");
    expect(m.updateRow).not.toHaveBeenCalled();
  });

  it("changes the fixture type from the known list", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 4 });
    const user = await open(true);
    await user.click(screen.getByTestId(`fixture-${FX}-key-edit`));
    await user.selectOptions(screen.getByTestId(`fixture-${FX}-key-input`), "F");
    await user.click(screen.getByTestId(`fixture-${FX}-key-save`));
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "fixture", id: FX, expectedVersion: 3, changes: { fixture_key: "F" } });
  });

  it("a conflict shows the conflict message", async () => {
    m.updateRow.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const user = await open(true);
    await user.click(screen.getByTestId(`legend-${LG1}-item-edit`));
    await user.type(screen.getByTestId(`legend-${LG1}-item-input`), "!");
    await user.click(screen.getByTestId(`legend-${LG1}-item-save`));
    expect(await screen.findByTestId("conflict-message")).toBeInTheDocument();
  });

  it("Remove asks first and sends the kind, id and version", async () => {
    m.removeRow.mockResolvedValue({ ok: true, version: 3 });
    const user = await open(true);
    await user.click(screen.getByTestId(`door-${DR}-remove`));
    expect(m.removeRow).not.toHaveBeenCalled();
    await user.click(screen.getByTestId(`door-${DR}-remove-confirm`));
    expect(m.removeRow).toHaveBeenCalledWith({ kind: "door", id: DR, expectedVersion: 3 });
  });

  it("adds a fixture (type, x and y required), a door and a legend item", async () => {
    m.addRow.mockResolvedValue({ ok: true, version: 1 });
    const user = await open(true);
    await user.click(screen.getByTestId("fixture-add-open"));
    await user.click(screen.getByTestId("fixture-add-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("fixture_key cannot be blank");
    await user.selectOptions(screen.getByTestId("fixture-add-key-input"), "EX");
    await user.type(screen.getByTestId("fixture-add-x-input"), "10");
    await user.type(screen.getByTestId("fixture-add-y-input"), "-20");
    await user.click(screen.getByTestId("fixture-add-save"));
    expect(m.addRow).toHaveBeenCalledWith({ kind: "fixture", code: "KS-TST", values: { fixture_key: "EX", x: 10, y: -20, inside: true } });
    await user.click(screen.getByTestId("legend-add-open"));
    await user.type(screen.getByTestId("legend-add-item-input"), "SW = Switch");
    await user.click(screen.getByTestId("legend-add-save"));
    expect(m.addRow).toHaveBeenLastCalledWith({ kind: "legend", code: "KS-TST", values: { item: "SW = Switch" } });
  });

  it("History of a fixture field lists changes and can restore the old value", async () => {
    m.getHistory.mockResolvedValue({
      ok: true,
      data: { entries: [{ id: 8, at: "2026-10-30T16:00:00Z", by: "Edie Editor", action: "update", source: "edit", changes: [{ column: "x", before: 40, after: 50 }] }], source: { x: 40 } },
    });
    m.restoreValue.mockResolvedValue({ ok: true, version: 5 });
    const user = await open(true);
    await user.click(screen.getByTestId(`fixture-${FX}-x-history`));
    const entry = await screen.findByTestId("history-entry");
    expect(entry).toHaveTextContent("40 → 50");
    await user.click(within(entry).getByTestId("restore-value"));
    expect(m.restoreValue).toHaveBeenCalledWith({ table: "fixtures", id: FX, expectedVersion: 3, column: "x", auditId: 8 });
  });

  it("removed rows are listed per kind and can be restored, also for a salon with none left", async () => {
    m.getRemovedRecords.mockImplementation(async ({ table }: { table: string }) => ({
      ok: true,
      data: table === "legend_items" ? [{ audit_id: 12, row_id: LG2, at: "2026-10-30T16:00:00Z", by: null, label: "E = Emergency light" }] : [],
    }));
    m.restoreRecord.mockResolvedValue({ ok: true, version: 2 });
    const user = await open(true, "NE-DMO");
    expect(screen.getByTestId("fixture-add-open")).toBeInTheDocument();
    expect(screen.getByTestId("door-add-open")).toBeInTheDocument();
    const entry = await screen.findByTestId("legend-removed-entry");
    await user.click(within(entry).getByTestId("restore-record"));
    expect(m.restoreRecord).toHaveBeenCalledWith({ table: "legend_items", auditId: 12 });
  });
});
