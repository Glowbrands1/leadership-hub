import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";
import type { SalonDataset } from "@/lib/salon/types";

const updateHvacUnit = vi.fn();
vi.mock("./actions", () => ({
  updateHvacUnit: (...a: unknown[]) => updateHvacUnit(...a),
  updateSalon: vi.fn(),
  addHvacUnit: vi.fn(),
  removeHvacUnit: vi.fn(),
  restoreValue: vi.fn(),
  revertToSource: vi.fn(),
  restoreRecord: vi.fn(),
  getHistory: vi.fn(async () => ({ ok: true, data: { entries: [], source: null } })),
  getRemovedRecords: vi.fn(async () => ({ ok: true, data: [] })),
}));

const { SalonDetailsApp } = await import("./SalonDetailsApp");

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";
const EDITOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function data(): SalonDataset {
  const d = makeFixture();
  d.ids = { hvac_units: { "KS-TST": [U1, U2, U3] } };
  const fresh = { version: 1, origin: "import" as const, updated_by: null, updated_at: null };
  d.meta = {
    hvac_units: {
      [U1]: { version: 4, origin: "manual", updated_by: EDITOR, updated_at: "2026-10-30T15:00:00Z" },
      [U2]: fresh,
      [U3]: fresh,
    },
  } as unknown as SalonDataset["meta"];
  return d;
}

async function openHvac(props: { canEdit?: boolean; names?: Record<string, string> }) {
  const user = userEvent.setup();
  render(<SalonDetailsApp data={data()} today={TODAY} {...props} />);
  await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
  await user.click(screen.getByRole("tab", { name: "HVAC" }));
  return user;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  updateHvacUnit.mockReset();
});

describe("HVAC editing", () => {
  it("viewers see no Edit button, no pencils and no inputs", async () => {
    await openHvac({ canEdit: false });
    expect(screen.queryByTestId("edit-toggle")).toBeNull();
    expect(document.querySelector('[data-testid$="-edit"]')).toBeNull();
    expect(document.querySelector("input")).toBeNull();
  });

  it("editors get the toggle; fields only open for editing once it is on", async () => {
    const user = await openHvac({ canEdit: true });
    expect(screen.queryByTestId(`hvac-${U1}-make-edit`)).toBeNull();
    await user.click(screen.getByTestId("edit-toggle"));
    expect(screen.getByTestId("edit-toggle")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId(`hvac-${U1}-make-edit`)).toBeInTheDocument();
    // Age and status are calculated: no pencil for them.
    expect(screen.queryByTestId(`hvac-${U1}-age-edit`)).toBeNull();
  });

  it("saves one field with the row's id and current version, then closes the field", async () => {
    updateHvacUnit.mockResolvedValue({ ok: true, version: 5 });
    const user = await openHvac({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId(`hvac-${U1}-make-edit`));
    const input = screen.getByTestId(`hvac-${U1}-make-input`);
    await user.clear(input);
    await user.type(input, "  Trane ");
    await user.click(screen.getByTestId(`hvac-${U1}-make-save`));
    await waitFor(() => expect(screen.queryByTestId(`hvac-${U1}-make-input`)).toBeNull());
    expect(updateHvacUnit).toHaveBeenCalledWith({ id: U1, expectedVersion: 4, changes: { make: "Trane" } });
  });

  it("Cancel closes the field without saving", async () => {
    const user = await openHvac({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId(`hvac-${U2}-sn-edit`));
    await user.type(screen.getByTestId(`hvac-${U2}-sn-input`), "X");
    await user.click(screen.getByTestId(`hvac-${U2}-sn-cancel`));
    expect(screen.queryByTestId(`hvac-${U2}-sn-input`)).toBeNull();
    expect(updateHvacUnit).not.toHaveBeenCalled();
  });

  it("catches a bad value in the browser and never calls the server", async () => {
    const user = await openHvac({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId(`hvac-${U2}-tons-edit`));
    const input = screen.getByTestId(`hvac-${U2}-tons-input`);
    await user.clear(input);
    await user.type(input, "lots");
    await user.click(screen.getByTestId(`hvac-${U2}-tons-save`));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("tons must be a number or blank");
    expect(updateHvacUnit).not.toHaveBeenCalled();
  });

  it("shows the database's field message when it refuses a value", async () => {
    updateHvacUnit.mockResolvedValue({ ok: false, error: { kind: "validation", message: 'mfg must look like "Mar 2019" or be blank', field: "mfg" } });
    const user = await openHvac({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId(`hvac-${U2}-make-edit`));
    await user.type(screen.getByTestId(`hvac-${U2}-make-input`), "Carrier");
    await user.click(screen.getByTestId(`hvac-${U2}-make-save`));
    expect(await screen.findByTestId("edit-error")).toHaveTextContent('mfg must look like "Mar 2019"');
    expect(screen.getByTestId(`hvac-${U2}-make-input`)).toHaveValue("Carrier"); // the draft is kept
  });

  it("a conflict shows the conflict message and keeps the draft for a retry", async () => {
    updateHvacUnit.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const user = await openHvac({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId(`hvac-${U2}-make-edit`));
    await user.type(screen.getByTestId(`hvac-${U2}-make-input`), "Carrier");
    await user.click(screen.getByTestId(`hvac-${U2}-make-save`));
    expect(await screen.findByTestId("conflict-message")).toHaveTextContent("Someone else changed this. Review and retry.");
    expect(screen.getByTestId(`hvac-${U2}-make-input`)).toHaveValue("Carrier");
  });

  it("an unreachable server is a retry message, not 'no access'", async () => {
    updateHvacUnit.mockRejectedValue(new Error("network"));
    const user = await openHvac({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId(`hvac-${U2}-make-edit`));
    await user.type(screen.getByTestId(`hvac-${U2}-make-input`), "C");
    await user.click(screen.getByTestId(`hvac-${U2}-make-save`));
    const err = await screen.findByTestId("edit-error");
    expect(err).toHaveTextContent(/try again/i);
    expect(err).not.toHaveTextContent(/no access/i);
  });

  it("everyone sees who last edited a changed unit; unedited units show nothing", async () => {
    await openHvac({ canEdit: false, names: { [EDITOR]: "Edie Editor" } });
    const notes = screen.getAllByTestId("last-edited-by");
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent("Last edited by Edie Editor · Oct 30, 2026");
  });

  it("falls back to 'a teammate' when the editor has no profile", async () => {
    await openHvac({ canEdit: false });
    expect(within(screen.getByTestId("last-edited-by")).getByText(/Last edited by a teammate/)).toBeInTheDocument();
  });

  it("without row ids (sample or file data) there is nothing to edit even for an editor", async () => {
    const user = userEvent.setup();
    render(<SalonDetailsApp data={makeFixture()} today={TODAY} canEdit />);
    await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
    await user.click(screen.getByRole("tab", { name: "HVAC" }));
    await user.click(screen.getByTestId("edit-toggle"));
    expect(document.querySelector('[data-testid$="-edit"]:not([data-testid="edit-toggle"])')).toBeNull();
  });
});
