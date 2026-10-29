import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";
import type { SalonDataset } from "@/lib/salon/types";

const m = {
  updateHvacUnit: vi.fn(),
  updateSalon: vi.fn(),
  addHvacUnit: vi.fn(),
  removeHvacUnit: vi.fn(),
  restoreValue: vi.fn(),
  revertToSource: vi.fn(),
  restoreRecord: vi.fn(),
  getHistory: vi.fn(),
  getRemovedRecords: vi.fn(),
};
vi.mock("./actions", () => ({
  updateHvacUnit: (...a: unknown[]) => m.updateHvacUnit(...a),
  updateSalon: (...a: unknown[]) => m.updateSalon(...a),
  addHvacUnit: (...a: unknown[]) => m.addHvacUnit(...a),
  removeHvacUnit: (...a: unknown[]) => m.removeHvacUnit(...a),
  restoreValue: (...a: unknown[]) => m.restoreValue(...a),
  revertToSource: (...a: unknown[]) => m.revertToSource(...a),
  restoreRecord: (...a: unknown[]) => m.restoreRecord(...a),
  getHistory: (...a: unknown[]) => m.getHistory(...a),
  getRemovedRecords: (...a: unknown[]) => m.getRemovedRecords(...a),
}));

const { SalonDetailsApp } = await import("./SalonDetailsApp");

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";

function data(): SalonDataset {
  const d = makeFixture();
  d.ids = { hvac_units: { "KS-TST": [U1, U2, U3] } };
  const fresh = { version: 1, origin: "import" as const, updated_by: null, updated_at: null };
  d.meta = { hvac_units: { [U1]: { ...fresh, version: 4, origin: "manual" }, [U2]: fresh, [U3]: fresh } } as unknown as SalonDataset["meta"];
  return d;
}

const ENTRIES = [
  { id: 12, at: "2026-10-30T16:00:00Z", by: "Edie Editor", action: "update", source: "edit", changes: [{ column: "make", before: "Carrier", after: "Trane" }] },
  { id: 9, at: "2026-10-29T16:00:00Z", by: null, action: "update", source: "restore", changes: [{ column: "make", before: "Demo", after: "Carrier" }, { column: "sn", before: "A", after: "B" }] },
];

async function open(canEdit: boolean) {
  const user = userEvent.setup();
  render(<SalonDetailsApp data={data()} today={TODAY} canEdit={canEdit} />);
  await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
  await user.click(screen.getByRole("tab", { name: "HVAC" }));
  if (canEdit) await user.click(screen.getByTestId("edit-toggle"));
  return user;
}

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  for (const f of Object.values(m)) f.mockReset();
  m.getHistory.mockResolvedValue({ ok: true, data: { entries: ENTRIES, source: { make: "Demo", sn: "H-1" } } });
  m.getRemovedRecords.mockResolvedValue({ ok: true, data: [] });
});

describe("History and restore (HVAC)", () => {
  it("viewers get no History buttons and never call the history function", async () => {
    await open(false);
    expect(document.querySelector('[data-testid$="-history"]')).toBeNull();
    expect(m.getHistory).not.toHaveBeenCalled();
    expect(m.getRemovedRecords).not.toHaveBeenCalled();
  });

  it("a field's History lists who, when, old and new, newest first, only for that field", async () => {
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U1}-make-history`));
    const list = await screen.findByTestId("history-list");
    expect(m.getHistory).toHaveBeenCalledWith({ table: "hvac_units", rowId: U1 });
    const entries = await within(list).findAllByTestId("history-entry");
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent("Edie Editor");
    expect(entries[0]).toHaveTextContent("Carrier → Trane");
    expect(entries[1]).toHaveTextContent("A teammate");
    expect(entries[1]).toHaveAttribute("data-source", "restore");
    expect(within(list).queryByText(/A → B/)).toBeNull(); // the serial-number change is not this field's
  });

  it("Restore old value sends the entry, the column and the current version, then reloads", async () => {
    m.restoreValue.mockResolvedValue({ ok: true, version: 5 });
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U1}-make-history`));
    const entry = (await screen.findAllByTestId("history-entry"))[0];
    await user.click(within(entry).getByTestId("restore-value"));
    expect(m.restoreValue).toHaveBeenCalledWith({ table: "hvac_units", id: U1, expectedVersion: 4, column: "make", auditId: 12 });
    await waitFor(() => expect(m.getHistory.mock.calls.length).toBeGreaterThan(1));
  });

  it("a restore that hits a newer version shows the conflict message", async () => {
    m.restoreValue.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U1}-make-history`));
    await user.click(within((await screen.findAllByTestId("history-entry"))[0]).getByTestId("restore-value"));
    expect(await screen.findByTestId("conflict-message")).toHaveTextContent("Someone else changed this. Review and retry.");
  });

  it("offers Revert to source value when the imported value differs, and sends the column", async () => {
    m.revertToSource.mockResolvedValue({ ok: true, version: 5 });
    m.getHistory.mockResolvedValue({ ok: true, data: { entries: ENTRIES, source: { make: "Carrier" } } });
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U1}-make-history`));
    const revert = await screen.findByTestId("revert-source");
    expect(revert).toHaveAttribute("data-column", "make");
    await user.click(revert);
    expect(m.revertToSource).toHaveBeenCalledWith({ table: "hvac_units", id: U1, expectedVersion: 4, column: "make" });
  });

  it("no revert button when the field already has the imported value", async () => {
    m.getHistory.mockResolvedValue({ ok: true, data: { entries: [], source: { make: "Demo" } } });
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U1}-make-history`));
    await screen.findByText(/No changes have been made here yet/);
    expect(screen.queryByTestId("revert-source")).toBeNull();
  });

  it("the unit's History lists every field's changes", async () => {
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U1}-history`));
    const list = await screen.findByTestId("history-list");
    expect(await within(list).findAllByTestId("history-change")).toHaveLength(3);
  });

  it("Remove asks first, then removes with the unit's version", async () => {
    m.removeHvacUnit.mockResolvedValue({ ok: true, version: 4 });
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U1}-remove`));
    expect(m.removeHvacUnit).not.toHaveBeenCalled();
    await user.click(screen.getByTestId(`hvac-${U1}-remove-confirm`));
    expect(m.removeHvacUnit).toHaveBeenCalledWith({ id: U1, expectedVersion: 4 });
  });

  it("Remove can be cancelled", async () => {
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U2}-remove`));
    await user.click(screen.getByTestId(`hvac-${U2}-remove-cancel`));
    expect(m.removeHvacUnit).not.toHaveBeenCalled();
    expect(screen.getByTestId(`hvac-${U2}-remove`)).toBeInTheDocument();
  });

  it("Add a unit needs a tag, checks values in the browser, then sends the values", async () => {
    m.addHvacUnit.mockResolvedValue({ ok: true, version: 1 });
    const user = await open(true);
    await user.click(screen.getByTestId("hvac-add-open"));
    await user.click(screen.getByTestId("hvac-add-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("tag cannot be blank");
    await user.type(screen.getByTestId("hvac-add-tag-input"), "TST-9");
    await user.type(screen.getByTestId("hvac-add-tons-input"), "lots");
    await user.click(screen.getByTestId("hvac-add-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("tons must be a number or blank");
    await user.clear(screen.getByTestId("hvac-add-tons-input"));
    await user.type(screen.getByTestId("hvac-add-tons-input"), "3.5");
    await user.type(screen.getByTestId("hvac-add-pos-input"), "Roof N");
    await user.click(screen.getByTestId("hvac-add-save"));
    expect(m.addHvacUnit).toHaveBeenCalledWith({ code: "KS-TST", values: { tag: "TST-9", tons: 3.5, pos: "Roof N" } });
  });

  it("removed units are listed with Restore this record", async () => {
    m.getRemovedRecords.mockResolvedValue({ ok: true, data: [{ audit_id: 31, row_id: U3, at: "2026-10-30T16:00:00Z", by: null, label: "Unit 3 · TST-3" }] });
    m.restoreRecord.mockResolvedValue({ ok: true, version: 2 });
    const user = await open(true);
    const entry = await screen.findByTestId("hvac-removed-entry");
    expect(entry).toHaveTextContent("Unit 3 · TST-3");
    await user.click(within(entry).getByTestId("restore-record"));
    expect(m.restoreRecord).toHaveBeenCalledWith({ table: "hvac_units", auditId: 31 });
  });

  it("an unreachable server while loading history is a retry message", async () => {
    m.getHistory.mockRejectedValue(new Error("down"));
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U2}-make-history`));
    const err = await screen.findByTestId("edit-error");
    expect(err).toHaveTextContent(/try again/i);
    expect(err).not.toHaveTextContent(/no access/i);
  });

  it("a conflict from a stale History panel stays visible after the list refreshes, with a note that it did", async () => {
    m.restoreValue.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const user = userEvent.setup();
    const { rerender } = render(<SalonDetailsApp data={data()} today={TODAY} canEdit />);
    await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
    await user.click(screen.getByRole("tab", { name: "HVAC" }));
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId(`hvac-${U1}-make-history`));
    await user.click(within((await screen.findAllByTestId("history-entry"))[0]).getByTestId("restore-value"));
    expect(await screen.findByTestId("conflict-message")).toBeInTheDocument();
    expect(screen.getByTestId("history-refreshed")).toHaveTextContent("The list has been refreshed.");
    // The page refreshes with the newer version (the Server Action does this); the message must survive the reload.
    const newer = data();
    newer.meta!.hvac_units[U1] = { ...newer.meta!.hvac_units[U1], version: 5 };
    const calls = m.getHistory.mock.calls.length;
    rerender(<SalonDetailsApp data={newer} today={TODAY} canEdit />);
    await waitFor(() => expect(m.getHistory.mock.calls.length).toBeGreaterThan(calls));
    expect(screen.getByTestId("conflict-message")).toBeInTheDocument();
    // The next click uses the new version and clears the old message.
    m.restoreValue.mockResolvedValue({ ok: true, version: 6 });
    await user.click(within((await screen.findAllByTestId("history-entry"))[0]).getByTestId("restore-value"));
    expect(m.restoreValue).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 5 }));
    await waitFor(() => expect(screen.queryByTestId("conflict-message")).toBeNull());
  });

  it("History after the session ended says to sign in", async () => {
    m.getHistory.mockRejectedValue(new Error("unexpected response"));
    vi.stubGlobal("fetch", vi.fn(async () => ({ type: "opaqueredirect", status: 0 })));
    const user = await open(true);
    await user.click(screen.getByTestId(`hvac-${U2}-make-history`));
    const err = await screen.findByTestId("edit-error");
    expect(err).toHaveAttribute("data-kind", "signin");
    expect(err).toHaveTextContent("Your session has expired. Sign in again, then retry.");
  });

  it("a salon with no HVAC units still offers Add a unit and the Removed units list while editing", async () => {
    m.getRemovedRecords.mockResolvedValue({ ok: true, data: [{ audit_id: 7, row_id: U3, at: "2026-10-30T16:00:00Z", by: null, label: "Unit 1 · NE-1" }] });
    m.restoreRecord.mockResolvedValue({ ok: true, version: 2 });
    const user = userEvent.setup();
    render(<SalonDetailsApp data={data()} today={TODAY} canEdit />);
    await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "NE-DMO");
    await user.click(screen.getByRole("tab", { name: "HVAC" }));
    expect(screen.queryByTestId("hvac-add-open")).toBeNull(); // not while Edit is off
    await user.click(screen.getByTestId("edit-toggle"));
    expect(screen.getByTestId("hvac-add-open")).toBeInTheDocument();
    const entry = await screen.findByTestId("hvac-removed-entry");
    await user.click(within(entry).getByTestId("restore-record"));
    expect(m.restoreRecord).toHaveBeenCalledWith({ table: "hvac_units", auditId: 7 });
    expect(m.getRemovedRecords).toHaveBeenCalledWith({ table: "hvac_units", code: "NE-DMO" });
  });

  it("viewers see only the plain empty state for a salon with no HVAC units", async () => {
    const user = userEvent.setup();
    render(<SalonDetailsApp data={data()} today={TODAY} canEdit={false} />);
    await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "NE-DMO");
    await user.click(screen.getByRole("tab", { name: "HVAC" }));
    expect(screen.getByText("No units for this salon in the asset export.")).toBeInTheDocument();
    expect(screen.queryByTestId("hvac-add-open")).toBeNull();
    expect(m.getRemovedRecords).not.toHaveBeenCalled();
  });
});
