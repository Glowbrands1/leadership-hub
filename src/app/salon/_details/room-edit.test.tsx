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

function data(): SalonDataset {
  const d = makeFixture();
  const rooms = d.SALONS["KS-TST"].rooms;
  const roomIds = rooms.map((_, i) => `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`);
  d.ids = { rooms: { "KS-TST": roomIds } };
  const fresh = { version: 2, origin: "import" as const, updated_by: null, updated_at: null };
  d.meta = { rooms: Object.fromEntries(roomIds.map((id) => [id, fresh])) } as unknown as SalonDataset["meta"];
  return d;
}

async function open(canEdit: boolean, tab = "Floor Plan") {
  const user = userEvent.setup();
  const d = data();
  render(<SalonDetailsApp data={d} today={TODAY} canEdit={canEdit} />);
  await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
  await user.click(screen.getByRole("tab", { name: tab }));
  if (canEdit) await user.click(screen.getByTestId("edit-toggle"));
  return { user, d, room1: d.ids!.rooms!["KS-TST"][0] };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  for (const f of Object.values(m)) f.mockReset();
  m.getHistory.mockResolvedValue({ ok: true, data: { entries: [], source: null } });
  m.getRemovedRecords.mockResolvedValue({ ok: true, data: [] });
});

describe("Floor Plan room editing", () => {
  it("viewers get no room editor and no history calls", async () => {
    await open(false);
    expect(screen.queryByTestId("room-tools")).toBeNull();
    expect(document.querySelector('[data-testid^="room-"]')).toBeNull();
    expect(m.getRemovedRecords).not.toHaveBeenCalled();
  });

  it("edits the selected room's dimensions with the room's id and version", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 3 });
    const { user, room1 } = await open(true);
    await user.click(screen.getByTestId(`room-${room1}-dims-edit`));
    const input = screen.getByTestId(`room-${room1}-dims-input`);
    await user.clear(input);
    await user.type(input, " 9 x 10 ");
    await user.click(screen.getByTestId(`room-${room1}-dims-save`));
    await waitFor(() => expect(screen.queryByTestId(`room-${room1}-dims-input`)).toBeNull());
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "room", id: room1, expectedVersion: 2, changes: { dims: "9 x 10" } });
  });

  it("changing a room that has a bed to Empty is refused in the browser with the reason", async () => {
    const { user, room1, d } = await open(true);
    const beds = d.SALONS["KS-TST"].rooms[0].equip!.length;
    expect(beds).toBeGreaterThan(0);
    await user.click(screen.getByTestId(`room-${room1}-level-edit`));
    await user.selectOptions(screen.getByTestId(`room-${room1}-level-input`), "empty");
    await user.click(screen.getByTestId(`room-${room1}-level-save`));
    expect(screen.getByTestId("edit-error")).toHaveTextContent(`has ${beds} bed${beds === 1 ? "" : "s"}. Remove them first, then set the room to Empty.`);
    expect(m.updateRow).not.toHaveBeenCalled();
  });

  it("a bed room cannot lose its number in the browser", async () => {
    const { user, room1 } = await open(true);
    await user.click(screen.getByTestId(`room-${room1}-roomId-edit`));
    await user.clear(screen.getByTestId(`room-${room1}-roomId-input`));
    await user.click(screen.getByTestId(`room-${room1}-roomId-save`));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("A bed room needs a room number.");
  });

  it("moves a room: geometry is numeric within limits", async () => {
    m.updateRow.mockResolvedValue({ ok: true, version: 3 });
    const { user, room1 } = await open(true);
    await user.click(screen.getByTestId(`room-${room1}-w-edit`));
    const input = screen.getByTestId(`room-${room1}-w-input`);
    await user.clear(input);
    await user.type(input, "0");
    await user.click(screen.getByTestId(`room-${room1}-w-save`));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("w must be a number between 1 and 5000");
    await user.clear(input);
    await user.type(input, "120.5");
    await user.click(screen.getByTestId(`room-${room1}-w-save`));
    expect(m.updateRow).toHaveBeenCalledWith({ kind: "room", id: room1, expectedVersion: 2, changes: { w: 120.5 } });
  });

  it("the database's refusal (a register reference) is shown as is", async () => {
    m.updateRow.mockResolvedValue({ ok: false, error: { kind: "validation", message: "Rm 1 is referenced by item D-T1 in the register. Deal with that item first, then change the number.", field: "roomId" } });
    const { user, room1 } = await open(true);
    await user.click(screen.getByTestId(`room-${room1}-roomId-edit`));
    const input = screen.getByTestId(`room-${room1}-roomId-input`);
    await user.clear(input);
    await user.type(input, "7");
    await user.click(screen.getByTestId(`room-${room1}-roomId-save`));
    expect(await screen.findByTestId("edit-error")).toHaveTextContent("is referenced by item D-T1");
  });

  it("Add a room needs a level, x, y, w and h; a bed room also needs a number", async () => {
    m.addRow.mockResolvedValue({ ok: true, version: 1 });
    const { user } = await open(true);
    await user.click(screen.getByTestId("room-add-open"));
    await user.click(screen.getByTestId("room-add-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("level cannot be blank");
    await user.selectOptions(screen.getByTestId("room-add-level-input"), "l2");
    for (const [k, v] of [["x", "10"], ["y", "20"], ["w", "80"], ["h", "60"]]) await user.type(screen.getByTestId(`room-add-${k}-input`), v);
    await user.click(screen.getByTestId("room-add-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent("A bed room needs a room number.");
    await user.type(screen.getByTestId("room-add-roomId-input"), "N1");
    await user.click(screen.getByTestId("room-add-save"));
    expect(m.addRow).toHaveBeenCalledWith({ kind: "room", code: "KS-TST", values: { level: "l2", x: 10, y: 20, w: 80, h: 60, room_id: "N1", stand_up: false, inactive: false } });
  });

  it("Remove a room asks first; the database refuses while it has beds", async () => {
    m.removeRow.mockResolvedValue({ ok: false, error: { kind: "validation", message: "Rm 1 still has 1 bed. Remove them first, then remove the room." } });
    const { user, room1 } = await open(true);
    await user.click(screen.getByTestId(`room-${room1}-remove`));
    expect(m.removeRow).not.toHaveBeenCalled();
    await user.click(screen.getByTestId(`room-${room1}-remove-confirm`));
    expect(m.removeRow).toHaveBeenCalledWith({ kind: "room", id: room1, expectedVersion: 2 });
    expect(await screen.findByTestId("edit-error")).toHaveTextContent("still has 1 bed");
  });

  it("after a room is removed its editor closes and no stale fields stay on screen", async () => {
    m.removeRow.mockResolvedValue({ ok: true, version: 2 });
    const { user, room1 } = await open(true);
    expect(screen.getByTestId(`room-${room1}-editor`)).toBeInTheDocument();
    await user.click(screen.getByTestId(`room-${room1}-remove`));
    await user.click(screen.getByTestId(`room-${room1}-remove-confirm`));
    expect(await screen.findByTestId(`room-${room1}-removed`)).toBeInTheDocument();
    expect(screen.queryByTestId(`room-${room1}-editor`)).toBeNull();
    expect(screen.queryByTestId(`room-${room1}-dims-edit`)).toBeNull();
  });

  it("after removing one room, another room's editor is fully editable (the removed state does not stick)", async () => {
    m.removeRow.mockResolvedValue({ ok: true, version: 2 });
    const { user, d, room1 } = await open(true);
    const ids = d.ids!.rooms!["KS-TST"];
    await user.click(screen.getByTestId(`room-${room1}-remove`));
    await user.click(screen.getByTestId(`room-${room1}-remove-confirm`));
    expect(await screen.findByTestId(`room-${room1}-removed`)).toBeInTheDocument();
    // Select another room on the plan (the first room is still in the mocked data, so it stays the fallback).
    const el = Array.from(document.querySelectorAll<SVGGElement>(".stc .plan .rm[data-room]")).find((n) => n.getAttribute("data-room") !== "1")!;
    await user.click(el);
    const other = ids.find((id) => screen.queryByTestId(`room-${id}-editor`))!;
    expect(other).toBeTruthy();
    expect(other).not.toBe(room1);
    expect(screen.queryByTestId(`room-${other}-removed`)).toBeNull();
    expect(screen.getByTestId(`room-${other}-dims-edit`)).toBeInTheDocument();
  });

  it("removed rooms can be restored", async () => {
    m.getRemovedRecords.mockResolvedValue({ ok: true, data: [{ audit_id: 51, row_id: "x", at: "2026-10-30T16:00:00Z", by: null, label: "Rm 9 · Spare" }] });
    m.restoreRecord.mockResolvedValue({ ok: true, version: 2 });
    const { user } = await open(true);
    const entry = await screen.findByTestId("room-removed-entry");
    await user.click(within(entry).getByTestId("restore-record"));
    expect(m.restoreRecord).toHaveBeenCalledWith({ table: "rooms", auditId: 51 });
  });

  it("the Dimensions tab points editors to the room editor", async () => {
    await open(true, "Dimensions");
    expect(screen.getByTestId("dims-edit-hint")).toHaveTextContent("Edit this room");
  });
});
