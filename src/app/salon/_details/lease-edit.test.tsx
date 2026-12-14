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

const { StcLeaseBook } = await import("@/app/leases/stc/StcLeaseBook");

const book = (canEdit: boolean) => <StcLeaseBook data={data()} today={TODAY} sample={false} isAdmin={false} filesEnabled={false} names={{}} canEdit={canEdit} />;

const DOC1 = "d1111111-1111-4111-8111-111111111111";
const ACT1 = "a1111111-1111-4111-8111-111111111111";
const ACT2 = "a2222222-2222-4222-8222-222222222222";
const BB1 = "b1111111-1111-4111-8111-111111111111";

function data(): SalonDataset {
  const d = makeFixture();
  const fresh = { version: 5, origin: "import" as const, updated_by: null, updated_at: null };
  d.ids = { lease_documents: { "KS-TST": [DOC1, "d2222222-2222-4222-8222-222222222222", "d3333333-3333-4333-8333-333333333333"] }, lease_actions: [ACT1, ACT2], billbacks: [BB1] };
  d.meta = {
    leases: { "KS-TST": fresh },
    lease_documents: Object.fromEntries(d.ids.lease_documents!["KS-TST"].map((id) => [id, fresh])),
    lease_actions: { [ACT1]: fresh, [ACT2]: fresh },
    billbacks: { [BB1]: fresh },
  } as unknown as SalonDataset["meta"];
  return d;
}

async function openSalon(canEdit: boolean) {
  const user = userEvent.setup();
  render(book(canEdit));
  await user.click(screen.getByRole("tab", { name: "Store files" }));
  await user.selectOptions(document.getElementById("stc-lease-salon") as HTMLSelectElement, "KS-TST");
  if (canEdit) await user.click(screen.getByTestId("edit-toggle"));
  return user;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  for (const f of Object.values(m)) f.mockReset();
  m.getHistory.mockResolvedValue({ ok: true, data: { entries: [], source: null } });
  m.getRemovedRecords.mockResolvedValue({ ok: true, data: [] });
});

describe("Lease editing", () => {
  it("viewers get no lease editor and make no history calls", async () => {
    await openSalon(false);
    expect(screen.queryByTestId("lease-KS-TST-section")).toBeNull();
    expect(screen.queryByTestId("lease-docs-editor")).toBeNull();
    expect(m.getRemovedRecords).not.toHaveBeenCalled();
  });

  it("edits a lease fact by the salon code with the lease's version", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 6 });
    const user = await openSalon(true);
    await user.click(screen.getByTestId("lease-KS-TST-owner-edit"));
    const input = screen.getByTestId("lease-KS-TST-owner-input");
    await user.clear(input);
    await user.type(input, " New owner ");
    await user.click(screen.getByTestId("lease-KS-TST-owner-save"));
    await waitFor(() => expect(screen.queryByTestId("lease-KS-TST-owner-input")).toBeNull());
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "lease", id: "KS-TST", expectedVersion: 5, changes: { owner: "New owner" } });
  });

  it("dates must be yyyy-mm-dd or blank, checked in the browser", async () => {
    const user = await openSalon(true);
    await user.click(screen.getByTestId("lease-KS-TST-expires-edit"));
    const input = screen.getByTestId("lease-KS-TST-expires-input");
    await user.clear(input);
    await user.type(input, "6/30/2027");
    await user.click(screen.getByTestId("lease-KS-TST-expires-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("expires must be a date like 2027-06-30, or blank");
    expect(m.updateRow).not.toHaveBeenCalled();
  });

  it("nested fields use their flat names; the HVAC gaps are a list; long text keeps line breaks", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 6 });
    const user = await openSalon(true);
    await user.click(screen.getByTestId("lease-KS-TST-cam_cap-edit"));
    const cap = screen.getByTestId("lease-KS-TST-cam_cap-input");
    await user.clear(cap);
    await user.type(cap, "line one{Enter}line two");
    await user.click(screen.getByTestId("lease-KS-TST-cam_cap-save"));
    expect(m.updateRow).toHaveBeenLastCalledWith({ kind: "lease", id: "KS-TST", expectedVersion: 5, changes: { cam_cap: "line one\nline two" } });
    await user.click(screen.getByTestId("lease-KS-TST-hvac_gaps-edit"));
    const gaps = screen.getByTestId("lease-KS-TST-hvac_gaps-input");
    await user.clear(gaps);
    await user.type(gaps, "first{Enter}{Enter}second");
    await user.click(screen.getByTestId("lease-KS-TST-hvac_gaps-save"));
    expect(m.updateRow).toHaveBeenLastCalledWith({ kind: "lease", id: "KS-TST", expectedVersion: 5, changes: { hvac_gaps: ["first", "second"] } });
  });

  it("a lease cannot be removed (no Remove button)", async () => {
    await openSalon(true);
    expect(screen.queryByTestId("lease-KS-TST-remove")).toBeNull();
  });

  it("a conflict shows the conflict message", async () => {
    m.updateRow.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const user = await openSalon(true);
    await user.click(screen.getByTestId("lease-KS-TST-status-edit"));
    await user.type(screen.getByTestId("lease-KS-TST-status-input"), "!");
    await user.click(screen.getByTestId("lease-KS-TST-status-save"));
    expect(await screen.findByTestId("conflict-message")).toBeInTheDocument();
  });

  it("documents: rename, add, remove and restore by file name", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 6 });
    m.addRow.mockResolvedValue({ ok: true, version: 1 });
    m.removeRow.mockResolvedValue({ ok: true, version: 5 });
    m.getRemovedRecords.mockImplementation(async ({ table }: { table: string }) => ({
      ok: true,
      data: table === "lease_documents" ? [{ audit_id: 9, row_id: "x", at: "2026-10-30T16:00:00Z", by: null, label: "Old Amendment.pdf" }] : [],
    }));
    m.restoreRecord.mockResolvedValue({ ok: true, version: 6 });
    const user = await openSalon(true);
    await user.click(screen.getByTestId(`leaseDoc-${DOC1}-file_name-edit`));
    const input = screen.getByTestId(`leaseDoc-${DOC1}-file_name-input`);
    await user.clear(input);
    await user.type(input, "Renamed.pdf");
    await user.click(screen.getByTestId(`leaseDoc-${DOC1}-file_name-save`));
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "leaseDoc", id: DOC1, expectedVersion: 5, changes: { file_name: "Renamed.pdf" } });
    await user.click(screen.getByTestId("leaseDoc-add-open"));
    await user.type(screen.getByTestId("leaseDoc-add-file_name-input"), "New.pdf");
    await user.click(screen.getByTestId("leaseDoc-add-save"));
    expect(m.addRow).toHaveBeenCalledWith({ kind: "leaseDoc", code: "KS-TST", values: { file_name: "New.pdf" } });
    await user.click(screen.getByTestId(`leaseDoc-${DOC1}-remove`));
    await user.click(screen.getByTestId(`leaseDoc-${DOC1}-remove-confirm`));
    expect(m.removeRow).toHaveBeenCalledWith({ kind: "leaseDoc", id: DOC1, expectedVersion: 5 });
    const entry = await screen.findByTestId("leaseDoc-removed-entry");
    await user.click(within(entry).getByTestId("restore-record"));
    expect(m.restoreRecord).toHaveBeenCalledWith({ table: "lease_documents", auditId: 9 });
  });

  it("the STC Lease Book's Actions & billbacks tab lets an editor edit actions and billbacks; adds send no salon code", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 6 });
    m.addRow.mockResolvedValue({ ok: true, version: 1 });
    const user = userEvent.setup();
    render(book(true));
    await user.click(screen.getByRole("tab", { name: "Actions & billbacks" }));
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId(`action-${ACT1}-due-edit`));
    const due = screen.getByTestId(`action-${ACT1}-due-input`);
    await user.clear(due);
    await user.type(due, "2030-03-01");
    await user.click(screen.getByTestId(`action-${ACT1}-due-save`));
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "action", id: ACT1, expectedVersion: 5, changes: { due: "2030-03-01" } });
    await user.click(screen.getByTestId(`billback-${BB1}-high-edit`));
    const high = screen.getByTestId(`billback-${BB1}-high-input`);
    await user.clear(high);
    await user.type(high, "99.999");
    await user.click(screen.getByTestId(`billback-${BB1}-high-save`));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("high can have at most 2 decimals");
    await user.click(screen.getByTestId("action-add-open"));
    await user.type(screen.getByTestId("action-add-action-input"), "Send notice");
    await user.type(screen.getByTestId("action-add-codes-input"), "KS-TST");
    await user.click(screen.getByTestId("action-add-save"));
    expect(m.addRow).toHaveBeenCalledWith({ kind: "action", code: "", values: { action: "Send notice", codes: ["KS-TST"] } });
    expect(m.getRemovedRecords).toHaveBeenCalledWith({ table: "lease_actions", code: "*" });
  });

  it("billbacks: low above high is refused in the browser", async () => {
    const user = userEvent.setup();
    render(book(true));
    await user.click(screen.getByRole("tab", { name: "Actions & billbacks" }));
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId("billback-add-open"));
    await user.type(screen.getByTestId("billback-add-code-input"), "KS-TST");
    await user.type(screen.getByTestId("billback-add-store-input"), "Store");
    await user.type(screen.getByTestId("billback-add-what-input"), "Roof");
    await user.type(screen.getByTestId("billback-add-low-input"), "500");
    await user.type(screen.getByTestId("billback-add-high-input"), "100");
    await user.click(screen.getByTestId("billback-add-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("low cannot be more than high");
    expect(m.addRow).not.toHaveBeenCalled();
  });
});
