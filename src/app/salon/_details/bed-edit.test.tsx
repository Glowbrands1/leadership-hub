import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";
import sample from "@/lib/salon/sample-dataset.json";
import type { SalonDataset } from "@/lib/salon/types";

const m = {
  updateBed: vi.fn(),
  addBed: vi.fn(),
  removeBed: vi.fn(),
  restoreValue: vi.fn(),
  revertToSource: vi.fn(),
  restoreRecord: vi.fn(),
  getHistory: vi.fn(),
  getRemovedRecords: vi.fn(),
};
vi.mock("./actions", () => ({
  updateHvacUnit: vi.fn(),
  updateSalon: vi.fn(),
  addHvacUnit: vi.fn(),
  removeHvacUnit: vi.fn(),
  updateBed: (...a: unknown[]) => m.updateBed(...a),
  addBed: (...a: unknown[]) => m.addBed(...a),
  removeBed: (...a: unknown[]) => m.removeBed(...a),
  restoreValue: (...a: unknown[]) => m.restoreValue(...a),
  revertToSource: (...a: unknown[]) => m.revertToSource(...a),
  restoreRecord: (...a: unknown[]) => m.restoreRecord(...a),
  getHistory: (...a: unknown[]) => m.getHistory(...a),
  getRemovedRecords: (...a: unknown[]) => m.getRemovedRecords(...a),
}));

const { SalonDetailsApp } = await import("./SalonDetailsApp");

function data(): SalonDataset {
  const d = makeFixture();
  const rooms = d.SALONS["KS-TST"].rooms;
  const roomIds = rooms.map((_, i) => `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`);
  d.ids = {
    rooms: { "KS-TST": roomIds },
    room_equipment: { "KS-TST": rooms.map((r, i) => (r.equip ?? []).map((_, j) => `bbbbbbbb-${String(i).padStart(4, "0")}-4000-8000-${String(j).padStart(12, "0")}`)) },
  };
  const fresh = { version: 1, origin: "import" as const, updated_by: null, updated_at: null };
  d.meta = { room_equipment: Object.fromEntries(d.ids.room_equipment!["KS-TST"].flat().map((id) => [id, fresh])) } as unknown as SalonDataset["meta"];
  return d;
}

async function open(canEdit: boolean) {
  const user = userEvent.setup();
  const d = data();
  render(<SalonDetailsApp data={d} today={TODAY} canEdit={canEdit} />);
  await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
  await user.click(screen.getByRole("tab", { name: "Equipment" }));
  if (canEdit) await user.click(screen.getByTestId("edit-toggle"));
  return { user, d };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  for (const f of Object.values(m)) f.mockReset();
  m.getHistory.mockResolvedValue({ ok: true, data: { entries: [], source: null } });
  m.getRemovedRecords.mockResolvedValue({ ok: true, data: [] });
});

describe("Equipment editing", () => {
  it("viewers get no bed controls and make no history calls", async () => {
    await open(false);
    expect(document.querySelector('[data-testid^="bed-"]')).toBeNull();
    expect(screen.queryByTestId("bed-tools")).toBeNull();
    expect(m.getRemovedRecords).not.toHaveBeenCalled();
  });

  it("an editor edits a bed's serial with the bed's id and version", async () => {
    m.updateBed.mockResolvedValue({ ok: true, version: 2 });
    const { user, d } = await open(true);
    const bedId = d.ids!.room_equipment!["KS-TST"].flat()[0];
    await user.click(screen.getByTestId(`bed-${bedId}-sn-edit`));
    const input = screen.getByTestId(`bed-${bedId}-sn-input`);
    await user.clear(input);
    await user.type(input, " NEW-1 ");
    await user.click(screen.getByTestId(`bed-${bedId}-sn-save`));
    await waitFor(() => expect(screen.queryByTestId(`bed-${bedId}-sn-input`)).toBeNull());
    expect(m.updateBed).toHaveBeenCalledWith({ id: bedId, expectedVersion: 1, changes: { sn: "NEW-1" } });
  });

  it("notes are one per line and are sent as a list", async () => {
    m.updateBed.mockResolvedValue({ ok: true, version: 2 });
    const { user, d } = await open(true);
    const bedId = d.ids!.room_equipment!["KS-TST"].flat()[0];
    await user.click(screen.getByTestId(`bed-${bedId}-notes-edit`));
    const box = screen.getByTestId(`bed-${bedId}-notes-input`);
    await user.clear(box);
    await user.type(box, "first{Enter}{Enter}second");
    await user.click(screen.getByTestId(`bed-${bedId}-notes-save`));
    expect(m.updateBed).toHaveBeenCalledWith({ id: bedId, expectedVersion: 1, changes: { notes: ["first", "second"] } });
  });

  it("the model is picked from the known models", async () => {
    m.updateBed.mockResolvedValue({ ok: true, version: 2 });
    const { user, d } = await open(true);
    const bedId = d.ids!.room_equipment!["KS-TST"].flat()[0];
    await user.click(screen.getByTestId(`bed-${bedId}-model-edit`));
    const select = screen.getByTestId(`bed-${bedId}-model-input`) as HTMLSelectElement;
    const other = Object.keys(d.MODELS).find((k) => k !== d.SALONS["KS-TST"].rooms.flatMap((r) => r.equip ?? [])[0].model)!;
    await user.selectOptions(select, other);
    await user.click(screen.getByTestId(`bed-${bedId}-model-save`));
    expect(m.updateBed).toHaveBeenCalledWith({ id: bedId, expectedVersion: 1, changes: { model: other } });
  });

  it("catches an over-long serial in the browser", async () => {
    const { user, d } = await open(true);
    const bedId = d.ids!.room_equipment!["KS-TST"].flat()[0];
    await user.click(screen.getByTestId(`bed-${bedId}-sn-edit`));
    const input = screen.getByTestId(`bed-${bedId}-sn-input`);
    await user.clear(input);
    await user.click(input);
    await user.paste("s".repeat(61));
    await user.click(screen.getByTestId(`bed-${bedId}-sn-save`));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("sn is too long (at most 60 characters)");
    expect(m.updateBed).not.toHaveBeenCalled();
  });

  it("a conflict shows the conflict message", async () => {
    m.updateBed.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const { user, d } = await open(true);
    const bedId = d.ids!.room_equipment!["KS-TST"].flat()[0];
    await user.click(screen.getByTestId(`bed-${bedId}-variant-edit`));
    await user.type(screen.getByTestId(`bed-${bedId}-variant-input`), "X");
    await user.click(screen.getByTestId(`bed-${bedId}-variant-save`));
    expect(await screen.findByTestId("conflict-message")).toBeInTheDocument();
  });

  it("Remove asks first, then removes with the bed's version", async () => {
    m.removeBed.mockResolvedValue({ ok: true, version: 1 });
    const { user, d } = await open(true);
    const bedId = d.ids!.room_equipment!["KS-TST"].flat()[0];
    await user.click(screen.getByTestId(`bed-${bedId}-remove`));
    expect(m.removeBed).not.toHaveBeenCalled();
    await user.click(screen.getByTestId(`bed-${bedId}-remove-confirm`));
    expect(m.removeBed).toHaveBeenCalledWith({ id: bedId, expectedVersion: 1 });
  });

  it("history of a bed field, with Restore old value for a notes list", async () => {
    m.getHistory.mockResolvedValue({
      ok: true,
      data: {
        entries: [{ id: 5, at: "2026-10-30T16:00:00Z", by: "Edie Editor", action: "update", source: "edit", changes: [{ column: "notes", before: ["old"], after: [] }] }],
        source: { notes: ["old"] },
      },
    });
    m.restoreValue.mockResolvedValue({ ok: true, version: 3 });
    const { user, d } = await open(true);
    const bedId = d.ids!.room_equipment!["KS-TST"].flat()[0];
    await user.click(screen.getByTestId(`bed-${bedId}-notes-history`));
    const entry = await screen.findByTestId("history-entry");
    expect(entry).toHaveTextContent("old → —");
    await user.click(within(entry).getByTestId("restore-value"));
    expect(m.restoreValue).toHaveBeenCalledWith({ table: "room_equipment", id: bedId, expectedVersion: 1, column: "notes", auditId: 5 });
  });

  it("Add a bed works for any numbered room, needs a model, and sends the room id", async () => {
    m.addBed.mockResolvedValue({ ok: true, version: 1 });
    const { user, d } = await open(true);
    const roomId = d.ids!.rooms!["KS-TST"][0];
    await user.click(screen.getByTestId(`room-${roomId}-add-open`));
    await user.click(screen.getByTestId(`room-${roomId}-add-save`));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("model cannot be blank");
    const model = Object.keys(d.MODELS)[0];
    await user.selectOptions(screen.getByTestId(`room-${roomId}-add-model-input`), model);
    await user.type(screen.getByTestId(`room-${roomId}-add-sn-input`), "ZZ-1");
    await user.click(screen.getByTestId(`room-${roomId}-add-save`));
    expect(m.addBed).toHaveBeenCalledWith({ roomId, values: { model, sn: "ZZ-1" } });
  });

  it("removed beds are listed under their room and can be restored", async () => {
    const { d } = await (async () => ({ d: data() }))();
    const roomId = d.ids!.rooms!["KS-TST"][1];
    m.getRemovedRecords.mockResolvedValue({ ok: true, data: [{ audit_id: 44, row_id: "x", at: "2026-10-30T16:00:00Z", by: null, label: "Rm 2 · Demo Bed", room_row_id: roomId }] });
    m.restoreRecord.mockResolvedValue({ ok: true, version: 2 });
    const user = userEvent.setup();
    render(<SalonDetailsApp data={d} today={TODAY} canEdit />);
    await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
    await user.click(screen.getByRole("tab", { name: "Equipment" }));
    await user.click(screen.getByTestId("edit-toggle"));
    const entry = await screen.findByTestId("bed-removed-entry");
    expect(within(screen.getByTestId(`room-${roomId}-tools`)).getByTestId("bed-removed-entry")).toBe(entry);
    await user.click(within(entry).getByTestId("restore-record"));
    expect(m.restoreRecord).toHaveBeenCalledWith({ table: "room_equipment", auditId: 44 });
  });

  it("an expired session on a bed save says to sign in", async () => {
    m.updateBed.mockRejectedValue(new Error("unexpected"));
    vi.stubGlobal("fetch", vi.fn(async () => ({ type: "opaqueredirect", status: 0 })));
    const { user, d } = await open(true);
    const bedId = d.ids!.room_equipment!["KS-TST"].flat()[0];
    await user.click(screen.getByTestId(`bed-${bedId}-variant-edit`));
    await user.type(screen.getByTestId(`bed-${bedId}-variant-input`), "X");
    await user.click(screen.getByTestId(`bed-${bedId}-variant-save`));
    expect(await screen.findByTestId("edit-error")).toHaveAttribute("data-kind", "signin");
    vi.unstubAllGlobals();
  });

  it("rooms listed as Empty or Utility get the explanation instead of an Add button", async () => {
    const d = data();
    d.SALONS["KS-TST"].rooms[0].level = "empty";
    d.SALONS["KS-TST"].rooms[1].level = "util";
    const user = userEvent.setup();
    render(<SalonDetailsApp data={d} today={TODAY} canEdit />);
    await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
    await user.click(screen.getByRole("tab", { name: "Equipment" }));
    await user.click(screen.getByTestId("edit-toggle"));
    const [r0, r1] = d.ids!.rooms!["KS-TST"];
    expect(screen.queryByTestId(`room-${r0}-add-open`)).toBeNull();
    expect(screen.getByTestId(`room-${r0}-add-blocked`)).toHaveTextContent(`Rm ${d.SALONS["KS-TST"].rooms[0].id} is listed as Empty on the plan. Change the room first (Floor Plan editing is coming), then add the bed.`);
    expect(screen.getByTestId(`room-${r1}-add-blocked`)).toHaveTextContent("is listed as Utility on the plan");
  });
});

describe("every bed has a card on the Equipment tab", () => {
  it("for every salon of the sample data (all levels the tab shows)", async () => {
    const d = sample as unknown as SalonDataset;
    const user = userEvent.setup();
    render(<SalonDetailsApp data={d} today={TODAY} />);
    for (const s of Object.values(d.SALONS)) {
      await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, s.code);
      await user.click(screen.getByRole("tab", { name: "Equipment" }));
      const bedRooms = s.rooms.filter((r) => r.id && ["l4", "vpro", "l3", "l2", "l1", "spa"].includes(r.level));
      const beds = bedRooms.reduce((n, r) => n + (r.equip?.length ?? 0), 0);
      const withoutBeds = bedRooms.filter((r) => !(r.equip?.length)).length;
      const cards = document.querySelectorAll(".stc [data-panel=equipment] .eq-grid .eq").length;
      expect(cards, s.code).toBe(beds + withoutBeds);
      // No bed hides in a room the tab does not show: every bed is in a bed room.
      expect(s.rooms.filter((r) => r.id && !bedRooms.includes(r)).every((r) => !(r.equip?.length)), `${s.code} has beds in a non-bed room`).toBe(true);
    }
  });
});
