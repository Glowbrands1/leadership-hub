import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportItem, ImportPreview } from "@/lib/salon/import";

const m = { previewImport: vi.fn(), applyImport: vi.fn(), undoImport: vi.fn(), listImports: vi.fn(), prepareSourceUploads: vi.fn(), rebuildPreview: vi.fn() };
vi.mock("../_details/actions", () => ({
  previewImport: (...a: unknown[]) => m.previewImport(...a),
  applyImport: (...a: unknown[]) => m.applyImport(...a),
  undoImport: (...a: unknown[]) => m.undoImport(...a),
  listImports: (...a: unknown[]) => m.listImports(...a),
  prepareSourceUploads: (...a: unknown[]) => m.prepareSourceUploads(...a),
  rebuildPreview: (...a: unknown[]) => m.rebuildPreview(...a),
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
    expect(screen.getByTestId("imp-found")).toHaveTextContent("We found 3 changes in your files.");
    expect(screen.getByTestId("imp-found")).toHaveTextContent("being left alone to protect edits made in the Hub");
    expect(screen.getByTestId("imp-conflicts")).toHaveTextContent("2");
    expect(sum).toHaveTextContent("KS-OLA");
    expect(sum).toHaveTextContent("The lease document names were not in your files");
    expect(sum).not.toHaveTextContent(/conflict|snapshot|dry run/i);
    expect(screen.getByTestId("imp-choose")).not.toHaveAttribute("open"); // the detailed lists are behind "Let me choose"
    expect(screen.getByTestId("imp-table-rooms")).toHaveTextContent("Rooms");
    expect(within(screen.getByTestId("imp-decisions")).getByTestId(`imp-item-${conflict.item}`)).toHaveTextContent("6 x 6"); // conflicts come first, with the Hub value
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
    expect(screen.getByTestId("imp-dryrun")).toHaveTextContent("Please decide the 1 item above first"); // the dropped record starts out left alone
    expect((screen.getByTestId("imp-note") as HTMLInputElement).value).toMatch(/^Upload /); // a default note
    await user.clear(screen.getByTestId("imp-note"));
    await user.type(screen.getByTestId("imp-note"), "Fall update");
    expect(apply).toBeDisabled();
    await user.click(screen.getByTestId(`imp-choice-${conflict.item}-dims-hub`));
    expect(apply).toBeEnabled();
    await user.click(screen.getByTestId(`imp-skip-${gone.item}`)); // un-skip it ...
    await user.click(screen.getByTestId(`imp-choice-${gone.item}-*-source`)); // ... and let the source win
    expect(screen.getByTestId("imp-dryrun")).toHaveTextContent("3 changes are made");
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

  describe("rebuild from the Excel/CSV files", () => {
    const FILES = ["SALON DETAILS (August 31, 2026).xlsx", "Assets Export 20261006.csv", "Lease_Portfolio_Master.xlsx", "HVAC Quick Reference - Sun Tan City.xlsx"];
    const folder = "0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69";
    const prep = FILES.map((name) => ({ name, path: `${folder}/${name}`, signedUrl: `https://files.example/upload/${encodeURIComponent(name)}?token=t`, token: "t", contentType: "application/octet-stream" }));
    const pick = (user: ReturnType<typeof userEvent.setup>, names = FILES) => user.upload(screen.getByTestId("imp-sources"), names.map((n) => new File(["data"], n)));

    it("uploads each file straight to the sources bucket, asks the server to parse them, and shows the same review", async () => {
      m.prepareSourceUploads.mockResolvedValue({ ok: true, data: prep });
      m.rebuildPreview.mockResolvedValue({ ok: true, data: preview([added]) });
      const put = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, status: 200 } as Response);
      const user = userEvent.setup({ applyAccept: false });
      render(<ImportScreen />);
      await pick(user);
      expect(screen.getByTestId("imp-check-salon")).toHaveAttribute("data-state", "ok");
      expect(screen.getByTestId("imp-check-docs")).toHaveAttribute("data-state", "optional");
      await user.click(screen.getByTestId("imp-rebuild-go"));
      expect(await screen.findByTestId("imp-summary")).toBeInTheDocument();
      expect(m.prepareSourceUploads).toHaveBeenCalledWith({ files: FILES.map((name) => ({ name, size: 4 })) });
      expect(put).toHaveBeenCalledTimes(4);
      expect((put.mock.calls[0] as [string, RequestInit])[1].method).toBe("PUT");
      expect(m.rebuildPreview).toHaveBeenCalledWith({ paths: prep.map((p) => p.path) });
      put.mockRestore();
    });

    it("shows a plain checklist: a tick for what is there, 'missing: <name>' for what is not, extra files ignored, and no button until it is complete", async () => {
      const user = userEvent.setup({ applyAccept: false });
      render(<ImportScreen />);
      await pick(user, [...FILES.slice(0, 3), "notes.txt"]);
      expect(screen.getByTestId("imp-check-salon")).toHaveTextContent("✓");
      expect(screen.getByTestId("imp-check-hvacref")).toHaveAttribute("data-state", "missing");
      expect(screen.getByTestId("imp-check-hvacref")).toHaveTextContent("missing: HVAC quick reference (Excel)");
      expect(screen.getByTestId("imp-extra")).toHaveTextContent("notes.txt");
      expect(screen.getByTestId("imp-rebuild-go")).toBeDisabled();
      expect(screen.getByTestId("imp-checklist")).not.toHaveTextContent(/not a source file|pattern/i);
      await pick(user, FILES);
      expect(screen.getByTestId("imp-rebuild-go")).toBeEnabled();
      expect(m.prepareSourceUploads).not.toHaveBeenCalled();
    });

    it("accepts spaces or underscores in file names (Lease Portfolio Master = Lease_Portfolio_Master)", async () => {
      const user = userEvent.setup({ applyAccept: false });
      render(<ImportScreen />);
      await pick(user, ["SALON_DETAILS (Aug 31, 2026).xlsx", "Assets_Export 20261006.csv", "Lease Portfolio Master.xlsx", "HVAC_Quick_Reference - Sun Tan City.xlsx", "lease docs.json"]);
      for (const k of ["salon", "assets", "leases", "hvacref"]) expect(screen.getByTestId(`imp-check-${k}`)).toHaveAttribute("data-state", "ok");
      expect(screen.getByTestId("imp-check-docs")).toHaveAttribute("data-state", "ok");
      expect(screen.getByTestId("imp-rebuild-go")).toBeEnabled();
    });

    it("shows a failed upload, and a parse error from the function in its own words", async () => {
      m.prepareSourceUploads.mockResolvedValue({ ok: true, data: prep });
      const put = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, status: 500 } as Response);
      const user = userEvent.setup({ applyAccept: false });
      render(<ImportScreen />);
      await pick(user);
      await user.click(screen.getByTestId("imp-rebuild-go"));
      expect(await screen.findByTestId("imp-error")).toHaveTextContent("could not be uploaded");
      expect(m.rebuildPreview).not.toHaveBeenCalled();
      put.mockResolvedValue({ ok: true, status: 200 } as Response);
      m.rebuildPreview.mockResolvedValue({ ok: false, error: { kind: "validation", message: "UNMAPPED LOCATION NE Nowhere stopped the build" } });
      await user.click(screen.getByTestId("imp-rebuild-go"));
      expect(await screen.findByTestId("imp-error")).toHaveTextContent("UNMAPPED LOCATION");
      put.mockRestore();
    });
  });

  it("after applying: a success card with Undo this upload and a way back; undoing says it was undone", async () => {
    m.previewImport.mockResolvedValue({ ok: true, data: preview([added]) });
    m.applyImport.mockResolvedValue({ ok: true, data: { batch: "b9", changes: { rooms: { add: 1 } } } });
    m.undoImport.mockResolvedValue({ ok: true, data: { batch: "b9", undone: 3, skipped: 0 } });
    const user = userEvent.setup();
    render(<ImportScreen />);
    await upload(user);
    await screen.findByTestId("imp-summary");
    await user.click(screen.getByTestId("imp-apply"));
    await user.click(screen.getByTestId("imp-confirm"));
    const done = await screen.findByTestId("imp-result");
    expect(done).toHaveTextContent("Done. The dashboard now shows the new data.");
    expect(screen.getByTestId("imp-back")).toHaveAttribute("href", "/salon");
    await user.click(screen.getByTestId("imp-undo-now"));
    expect(m.undoImport).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("imp-undo-now-confirm"));
    expect(m.undoImport).toHaveBeenCalledWith({ batch: "b9", onlyUntouched: false });
    expect(await screen.findByText("The upload was undone.")).toBeInTheDocument();
  });

  it("leads with the Excel-files card and keeps the dataset-file box behind Advanced", async () => {
    render(<ImportScreen />);
    expect(screen.getByTestId("imp-rebuild")).toHaveTextContent("Update Salon Details from your Excel files");
    expect(screen.getByTestId("imp-advanced")).not.toHaveAttribute("open");
    expect(screen.getByTestId("imp-advanced")).toHaveTextContent("Advanced");
  });

  describe("an upload older than the Hub", () => {
    const clearing: ImportItem = {
      item: "rooms|S/9",
      table: "rooms",
      key: "S/9",
      op: "update",
      salon: "S",
      problems: [],
      cols: [
        { col: "map_label", base: "Wellness", cur: "Wellness", cand: null, in_cand: true, st: "take" },
        { col: "dims", base: "8 x 8", cur: "8 x 8", cand: "9 x 9", in_cand: true, st: "take" },
      ],
    };
    const sqft: ImportItem = { item: "salons|S", table: "salons", key: "S", op: "update", salon: "S", problems: [], cols: [{ col: "sqft", base: "3,841", cur: "3,841", cand: null, in_cand: true, st: "take" }] };
    const gap: ImportItem = { item: "data_gaps|S/Rm 4 is empty", table: "data_gaps", key: "S/Rm 4 is empty", op: "add", salon: "S", problems: [], cols: [{ col: "*", cand: { item: "Rm 4 is empty" } }] };
    const other: ImportItem = { item: "rooms|T/IMP2", table: "rooms", key: "T/IMP2", op: "add", salon: "T", problems: [], cols: [{ col: "*", cand: { room_id: "IMP1" } }] };
    const all = [clearing, sqft, gap, other, added];

    async function open() {
      const p = preview(all);
      p.summary.bySalon = { S: 4, T: 1 };
      m.previewImport.mockResolvedValue({ ok: true, data: p });
      const user = userEvent.setup();
      render(<ImportScreen />);
      await upload(user);
      await screen.findByTestId("imp-summary");
      await user.type(screen.getByTestId("imp-note"), "x");
      return user;
    }
    const apply = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByTestId("imp-apply")).then(() => user.click(screen.getByTestId("imp-confirm")));

    it("clearing changes and data-gap additions get their own groups with a warning and start out skipped", async () => {
      m.applyImport.mockResolvedValue({ ok: true, data: { batch: "b", changes: {} } });
      const user = await open();
      expect(screen.getByTestId("imp-clearing-warning")).toHaveTextContent("would remove 2 values or records the Hub currently shows");
      expect(within(screen.getByTestId("imp-group-clearing")).getByTestId(`imp-item-${clearing.item}`)).toBeInTheDocument();
      expect(within(screen.getByTestId("imp-group-clearing")).getByTestId(`imp-item-${sqft.item}`)).toBeInTheDocument();
      expect(within(screen.getByTestId("imp-group-gaps")).getByTestId(`imp-item-${gap.item}`)).toBeInTheDocument();
      expect(screen.getByTestId("imp-table-rooms")).not.toHaveTextContent("S/9"); // grouped elsewhere
      await apply(user);
      const sent = m.applyImport.mock.calls[0][0] as { choices: Record<string, unknown> };
      expect(sent.choices[clearing.item]).toEqual({ map_label: "hub" }); // keeps the Hub label, still takes the new dims
      expect(sent.choices[sqft.item]).toEqual({ sqft: "hub" });
      expect(sent.choices[gap.item]).toBe("skip");
      expect(sent.choices[other.item]).toBeUndefined();
    });

    it("the apply summary says per table what will change and what is skipped", async () => {
      const user = await open();
      expect(within(screen.getByTestId("imp-apply-table-data_gaps")).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Data gaps", "0", "1"]);
      expect(within(screen.getByTestId("imp-apply-table-salons")).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Salon details", "0", "1"]);
      expect(within(screen.getByTestId("imp-apply-table-rooms")).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Rooms", "3", "0"]);
      await user.click(screen.getByTestId("imp-skip-all"));
      expect(within(screen.getByTestId("imp-apply-table-rooms")).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Rooms", "0", "3"]);
      expect(screen.getByTestId("imp-apply")).toBeDisabled(); // nothing left to apply
    });

    it("bulk choices: skip all, skip a table, skip a salon, skip every clearing change, back to the safe defaults, take everything", async () => {
      const user = await open();
      await user.click(screen.getByTestId("imp-take-all"));
      expect(within(screen.getByTestId("imp-apply-table-data_gaps")).getAllByRole("cell")[1]).toHaveTextContent("1");
      expect(within(screen.getByTestId("imp-apply-table-salons")).getAllByRole("cell")[1]).toHaveTextContent("1");
      await user.click(screen.getByTestId("imp-skip-clearing"));
      expect(within(screen.getByTestId("imp-apply-table-salons")).getAllByRole("cell")[2]).toHaveTextContent("1");
      expect(within(screen.getByTestId("imp-apply-table-rooms")).getAllByRole("cell")[1]).toHaveTextContent("3"); // the room still takes its dims
      await user.click(screen.getByTestId("imp-skip-table-rooms"));
      expect(within(screen.getByTestId("imp-apply-table-rooms")).getAllByRole("cell")[2]).toHaveTextContent("3");
      await user.click(screen.getByTestId("imp-reset"));
      expect(within(screen.getByTestId("imp-apply-table-rooms")).getAllByRole("cell")[1]).toHaveTextContent("3");
      await user.click(screen.getByTestId("imp-skip-salon-T"));
      expect(within(screen.getByTestId("imp-apply-table-rooms")).getAllByRole("cell")[2]).toHaveTextContent("1");
      await user.click(screen.getByTestId("imp-skip-group-gaps"));
      expect(within(screen.getByTestId("imp-apply-table-data_gaps")).getAllByRole("cell")[2]).toHaveTextContent("1");
    });

    it("a field can be switched back to the source's value", async () => {
      m.applyImport.mockResolvedValue({ ok: true, data: { batch: "b", changes: {} } });
      const user = await open();
      await user.click(screen.getByTestId(`imp-choice-${clearing.item}-map_label-source`));
      await apply(user);
      expect((m.applyImport.mock.calls[0][0] as { choices: Record<string, unknown> }).choices[clearing.item]).toEqual({ map_label: "source" });
    });
  });
});
