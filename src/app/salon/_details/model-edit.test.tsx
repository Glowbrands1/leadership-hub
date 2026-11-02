import { render, screen, within } from "@testing-library/react";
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

function data(): SalonDataset {
  const d = makeFixture();
  const fresh = { version: 3, origin: "import" as const, updated_by: null, updated_at: null };
  d.meta = { equipment_models: Object.fromEntries(Object.keys(d.MODELS).map((k) => [k, fresh])) } as unknown as SalonDataset["meta"];
  return d;
}

async function open(canEdit: boolean) {
  const user = userEvent.setup();
  render(<SalonDetailsApp data={data()} today={TODAY} canEdit={canEdit} />);
  await user.click(screen.getByRole("tab", { name: "Bed Models & Lamps" }));
  if (canEdit) await user.click(screen.getByTestId("edit-toggle"));
  return user;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  for (const f of Object.values(m)) f.mockReset();
  m.getHistory.mockResolvedValue({ ok: true, data: { entries: [], source: null } });
  m.getRemovedRecords.mockResolvedValue({ ok: true, data: [] });
});

describe("Bed Models & Lamps editing", () => {
  it("viewers get no model controls and no history calls", async () => {
    await open(false);
    expect(screen.queryByTestId("model-tools")).toBeNull();
    expect(document.querySelector('[data-testid^="model-demo4"]')).toBeNull();
    expect(m.getRemovedRecords).not.toHaveBeenCalled();
  });

  it("edits a model's name with its key and version; History for a field asks for that model's history", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 4 });
    const user = await open(true);
    await user.click(screen.getByTestId("model-demo4-section").querySelector("summary") as HTMLElement);
    await user.click(screen.getByTestId("model-demo4-name-edit"));
    const input = screen.getByTestId("model-demo4-name-input");
    await user.clear(input);
    await user.type(input, "  Demo Instant 2000 ");
    await user.click(screen.getByTestId("model-demo4-name-save"));
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "model", id: "demo4", expectedVersion: 3, changes: { name: "Demo Instant 2000" } });
    await user.click(screen.getByTestId("model-demo4-name-history"));
    expect(m.getHistory).toHaveBeenCalledWith({ table: "equipment_models", rowId: "demo4" });
  });

  it("shows the lamps one per line and saves them as lamp rows", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 4 });
    const user = await open(true);
    await user.click(screen.getByTestId("model-demo4-section").querySelector("summary") as HTMLElement);
    await user.click(screen.getByTestId("model-demo4-lamps-edit"));
    const input = screen.getByTestId("model-demo4-lamps-input") as HTMLTextAreaElement;
    expect(input.value).toBe("Top | 12 | 600w HP | D-100 | Demo HP lamp\nBottom | 18 | 600w HP | D-100 | Demo HP lamp");
    await user.clear(input);
    await user.type(input, "Top | 10 | 500w | X-1 | New{enter}Facial | 2 | 200w | X-2 | ");
    await user.click(screen.getByTestId("model-demo4-lamps-save"));
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "model", id: "demo4", expectedVersion: 3, changes: { lamps: [["Top", 10, "500w", "X-1", "New"], ["Facial", 2, "200w", "X-2", ""]] } });
  });

  it("says what is wrong with a lamp line before saving", async () => {
    const user = await open(true);
    await user.click(screen.getByTestId("model-demo4-section").querySelector("summary") as HTMLElement);
    await user.click(screen.getByTestId("model-demo4-lamps-edit"));
    const input = screen.getByTestId("model-demo4-lamps-input");
    await user.clear(input);
    await user.type(input, "Top | ten | 500w | X-1 | d");
    await user.click(screen.getByTestId("model-demo4-lamps-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("lamp row 1: count must be a whole number from 0 to 999");
    await user.clear(input);
    await user.type(input, "Top | 1 | 500w");
    await user.click(screen.getByTestId("model-demo4-lamps-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("lamp row 1 must have 5 parts");
    expect(m.updateRow).not.toHaveBeenCalled();
  });

  it("checks the total and a blank name before saving; a blank total clears it", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 4 });
    const user = await open(true);
    await user.click(screen.getByTestId("model-demo4-section").querySelector("summary") as HTMLElement);
    await user.click(screen.getByTestId("model-demo4-total-edit"));
    const input = screen.getByTestId("model-demo4-total-input");
    await user.clear(input);
    await user.type(input, "100");
    await user.click(screen.getByTestId("model-demo4-total-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("total must be a whole number from 1 to 99, or blank");
    await user.clear(input);
    await user.click(screen.getByTestId("model-demo4-total-save"));
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "model", id: "demo4", expectedVersion: 3, changes: { total: "" } });
  });

  it("adds a model from its name, short name, maker and level, with its lamps", async () => {
    m.addRow.mockResolvedValue({ ok: true, version: 1 });
    const user = await open(true);
    await user.click(screen.getByTestId("model-add-open"));
    await user.click(screen.getByTestId("model-add-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("name cannot be blank");
    await user.type(screen.getByTestId("model-add-name-input"), "Brand New 9");
    await user.type(screen.getByTestId("model-add-short-input"), "New 9");
    await user.type(screen.getByTestId("model-add-maker-input"), "New Co");
    await user.selectOptions(screen.getByTestId("model-add-level-input"), "l2");
    await user.type(screen.getByTestId("model-add-lamps-input"), "Top | 20 | 120w | N-1 | Lamp");
    await user.click(screen.getByTestId("model-add-save"));
    expect(m.addRow).toHaveBeenCalledWith({ kind: "model", code: "", values: { name: "Brand New 9", short: "New 9", maker: "New Co", level: "l2", lamps: [["Top", 20, "120w", "N-1", "Lamp"]] } });
  });

  it("Remove asks first and shows the database's refusal while beds use the model", async () => {
    m.removeRow.mockResolvedValue({ ok: false, error: { kind: "validation", message: "3 beds use this model: remove or change them first" } });
    const user = await open(true);
    await user.click(screen.getByTestId("model-demo4-section").querySelector("summary") as HTMLElement);
    await user.click(screen.getByTestId("model-demo4-remove"));
    expect(m.removeRow).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("model-demo4-remove-confirm"));
    expect(m.removeRow).toHaveBeenCalledWith({ kind: "model", id: "demo4", expectedVersion: 3 });
    expect(await screen.findByTestId("edit-error")).toHaveTextContent("3 beds use this model");
  });

  it("removed models are listed and can be restored", async () => {
    m.getRemovedRecords.mockResolvedValue({ ok: true, data: [{ audit_id: 61, row_id: "oldmodel", at: "2026-10-30T16:00:00Z", by: null, label: "Old Model · Old Co" }] });
    m.restoreRecord.mockResolvedValue({ ok: true, version: 2 });
    const user = await open(true);
    const entry = await screen.findByTestId("model-removed-entry");
    expect(m.getRemovedRecords).toHaveBeenCalledWith({ table: "equipment_models", code: "*" });
    await user.click(within(entry).getByTestId("restore-record"));
    expect(m.restoreRecord).toHaveBeenCalledWith({ table: "equipment_models", auditId: 61 });
  });
});
