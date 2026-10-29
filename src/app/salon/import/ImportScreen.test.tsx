import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportItem, ImportPreview } from "@/lib/salon/import";

const m = { previewImport: vi.fn(), applyImport: vi.fn(), undoImport: vi.fn(), listImports: vi.fn() };
vi.mock("../_details/actions", () => ({
  previewImport: (...a: unknown[]) => m.previewImport(...a),
  applyImport: (...a: unknown[]) => m.applyImport(...a),
  undoImport: (...a: unknown[]) => m.undoImport(...a),
  listImports: (...a: unknown[]) => m.listImports(...a),
}));

const { ImportScreen } = await import("./ImportScreen");

const conflict: ImportItem = {
  item: "rooms|S/1",
  table: "rooms",
  key: "S/1",
  op: "conflict",
  salon: "S",
  problems: [],
  cols: [
    { col: "dims", base: "8 x 8", cur: "6 x 6", cand: "9 x 9", in_cand: true, st: "conflict" },
    { col: "level", base: "l2", cur: "l2", cand: "l3", in_cand: true, st: "take" },
  ],
};
const added: ImportItem = { item: "rooms|S/IMP1", table: "rooms", key: "S/IMP1", op: "add", salon: "S", problems: [], cols: [{ col: "*", cand: { room_id: "IMP1", level: "l2" } }] };
const gone: ImportItem = { item: "doors|S/Front", table: "doors", key: "S/Front", op: "conflict_remove", salon: "S", problems: [], cols: [{ col: "*", cur: { label: "Front", w: 69 }, base: { label: "Front", w: 68 } }] };
const bad: ImportItem = { item: "rooms|S/BAD", table: "rooms", key: "S/BAD", op: "add", salon: "S", problems: [{ col: "level", message: "level must be one of l1, l2" }], cols: [{ col: "*", cand: { level: "l9" } }] };
const kept: ImportItem = { item: "doors|S/Back", table: "doors", key: "S/Back", op: "kept_removed", salon: "S", problems: [], cols: [{ col: "*", cand: { label: "Back" } }] };

const REVIEW = "0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69";
const preview = (items: ImportItem[]): ImportPreview => ({
  review: REVIEW,
  sha256: "abc",
  summary: {
    ops: { conflict: 1, add: 2, conflict_remove: 1, kept_removed: 1 },
    byTable: { rooms: { conflict: 1, add: 2 }, doors: { conflict_remove: 1, kept_removed: 1 } },
    bySalon: { S: 5 },
    conflicts: 2,
    blocked: 1,
    missingSalons: ["KS-OLA"],
    documentsCompared: false,
  },
  items,
});

const DATASET = JSON.stringify({ SALONS: { S: {} } });

async function upload(user: ReturnType<typeof userEvent.setup>, text = DATASET) {
  await user.upload(screen.getByTestId("imp-file"), new File([text], "dataset.json", { type: "application/json" }));
  await user.click(screen.getByTestId("imp-review"));
}

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.listImports.mockResolvedValue({ ok: true, data: [] });
});

describe("Import screen", () => {
  it("shows the dry run: counts, tables, salons left alone, documents not compared", async () => {
    m.previewImport.mockResolvedValue({ ok: true, data: preview([conflict, added, gone, kept]) });
    const user = userEvent.setup();
    render(<ImportScreen />);
    await upload(user);
    const sum = await screen.findByTestId("imp-summary");
    expect(m.previewImport).toHaveBeenCalledWith({ text: DATASET });
    expect(sum).toHaveTextContent("2 records need a decision");
    expect(sum).toHaveTextContent("KS-OLA");
    expect(sum).toHaveTextContent("Lease document names were not in this upload");
    expect(screen.getByTestId("imp-table-rooms")).toHaveTextContent("Rooms");
    expect(within(screen.getByTestId(`imp-item-${conflict.item}`)).getByText("6 x 6")).toBeInTheDocument(); // the Hub value
    expect(screen.getByTestId(`imp-item-${kept.item}`)).toHaveTextContent("stays removed");
  });

  it("will not apply until every conflict has a side and a note is given; then confirms and applies one batch", async () => {
    m.previewImport.mockResolvedValue({ ok: true, data: preview([conflict, added, gone]) });
    m.applyImport.mockResolvedValue({ ok: true, data: { batch: "b1", changes: { rooms: { update: 1, add: 1 } } } });
    const user = userEvent.setup();
    render(<ImportScreen />);
    await upload(user);
    await screen.findByTestId("imp-summary");
    const apply = screen.getByTestId("imp-apply");
    expect(apply).toBeDisabled();
    expect(screen.getByTestId("imp-dryrun")).toHaveTextContent("2 conflicts still need a side");
    await user.type(screen.getByTestId("imp-note"), "Fall update");
    expect(apply).toBeDisabled();
    await user.click(screen.getByTestId(`imp-choice-${conflict.item}-dims-hub`));
    await user.click(screen.getByTestId(`imp-choice-${gone.item}-*-source`));
    expect(apply).toBeEnabled();
    expect(screen.getByTestId("imp-dryrun")).toHaveTextContent("1 changed in the source");
    expect(screen.getByTestId("imp-dryrun")).toHaveTextContent("1 gone from the source");
    await user.click(apply);
    expect(m.applyImport).not.toHaveBeenCalled(); // asks first
    await user.click(screen.getByTestId("imp-confirm"));
    await waitFor(() => expect(m.applyImport).toHaveBeenCalledTimes(1));
    expect(m.applyImport).toHaveBeenCalledWith({ review: REVIEW, choices: { [conflict.item]: { dims: "hub" }, [gone.item]: "source" }, note: "Fall update" });
    expect(await screen.findByTestId("imp-result")).toBeInTheDocument();
  });

  it("a record that fails the edit rules blocks the apply until it is skipped", async () => {
    m.previewImport.mockResolvedValue({ ok: true, data: preview([bad, added]) });
    const user = userEvent.setup();
    render(<ImportScreen />);
    await upload(user);
    await screen.findByTestId("imp-summary");
    await user.type(screen.getByTestId("imp-note"), "x");
    expect(screen.getByTestId(`imp-item-${bad.item}`)).toHaveTextContent("level must be one of");
    expect(screen.getByTestId("imp-apply")).toBeDisabled();
    await user.click(screen.getByTestId(`imp-skip-${bad.item}`));
    expect(screen.getByTestId("imp-apply")).toBeEnabled();
    expect(screen.getByTestId(`imp-item-${bad.item}`)).toHaveTextContent("Skipped");
  });

  it("shows a stale review as the database words it, and keeps the choices", async () => {
    m.previewImport.mockResolvedValue({ ok: true, data: preview([added]) });
    m.applyImport.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "The data changed since this review. Run the review again." } });
    const user = userEvent.setup();
    render(<ImportScreen />);
    await upload(user);
    await screen.findByTestId("imp-summary");
    await user.type(screen.getByTestId("imp-note"), "x");
    await user.click(screen.getByTestId("imp-apply"));
    await user.click(screen.getByTestId("imp-confirm"));
    expect(await screen.findByTestId("imp-error")).toHaveTextContent("The data changed since this review");
  });

  it("refuses a file that is not a dataset without calling the server, and shows a server refusal", async () => {
    const user = userEvent.setup();
    render(<ImportScreen />);
    await upload(user, "not json");
    expect(await screen.findByTestId("imp-error")).toHaveTextContent("not valid JSON");
    expect(m.previewImport).not.toHaveBeenCalled();
    m.previewImport.mockResolvedValue({ ok: false, error: { kind: "forbidden", message: "Only a Leadership Hub administrator can import source data." } });
    await upload(user);
    expect(await screen.findByTestId("imp-error")).toHaveTextContent("Only a Leadership Hub administrator");
  });

  it("lists earlier imports and undoes one in a single confirmed action; a changed record offers the partial undo", async () => {
    const batch = { id: "b1", at: "2026-10-30T15:00:00Z", by: "Pat Admin", note: "Fall update", summary: { changes: { rooms: { update: 2, add: 1 } } }, undoneAt: null };
    m.listImports.mockResolvedValue({ ok: true, data: [batch] });
    m.undoImport.mockResolvedValueOnce({ ok: false, error: { kind: "conflict", message: "3 records changed after this import (for example rooms x)." } });
    m.undoImport.mockResolvedValueOnce({ ok: true, data: { batch: "b1", undone: 2, skipped: 1 } });
    const user = userEvent.setup();
    render(<ImportScreen />);
    const row = await screen.findByTestId("imp-batch-b1");
    expect(row).toHaveTextContent("Pat Admin");
    expect(row).toHaveTextContent("3 changes");
    await user.click(screen.getByTestId("imp-undo-b1"));
    expect(m.undoImport).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("imp-undo-confirm-b1"));
    expect(m.undoImport).toHaveBeenLastCalledWith({ batch: "b1", onlyUntouched: false });
    expect(await screen.findByTestId("imp-error")).toHaveTextContent("changed after this import");
    await user.click(screen.getByTestId("imp-undo-partial-b1"));
    expect(m.undoImport).toHaveBeenLastCalledWith({ batch: "b1", onlyUntouched: true });
    await waitFor(() => expect(m.listImports).toHaveBeenCalledTimes(2));
  });
});
