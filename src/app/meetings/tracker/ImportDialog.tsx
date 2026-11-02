"use client";

import { useState } from "react";
import { Button, Modal } from "@/components/ui";
import { parseExport, type ImportPreview } from "@/lib/tracker/importer";
import type { LoadedTracker } from "@/lib/tracker/tracker";
import type { TrackerV2 } from "@/lib/tracker/v2";
import { coreToVto } from "@/lib/tracker/core";
import type { CoreImport } from "./actions";
import type { SaveTrackerFn } from "./TrackerView";

/**
 * Admin import of a Quarterly Tracker export: the file is read in this browser (it is not uploaded anywhere), a
 * preview says what is in it and what it replaces, and Confirm makes ONE normal versioned save, so the version it
 * replaces stays in History and can be restored.
 */
export function ImportDialog({
  version,
  save,
  onImported,
  onStale,
  importCore,
}: {
  version: number;
  save: SaveTrackerFn;
  onImported: (doc: TrackerV2, version: number) => void;
  onStale: (latest: LoadedTracker) => void;
  /** Saves the export's business-plan part into the Leadership Business Plan (a separate, optional step). */
  importCore?: (core: unknown) => Promise<CoreImport>;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState("");
  /** After the tracker is imported: the optional Business Plan step. */
  const [coreStep, setCoreStep] = useState<{ core: Record<string, unknown>; summary: string[]; done?: string[] } | null>(null);

  const reset = () => {
    setCoreStep(null);
    setPreview(null);
    setError(null);
    setFileName("");
    setBusy(false);
  };

  async function read(file: File | undefined) {
    reset();
    if (!file) return;
    setFileName(file.name);
    if (file.size > 900_000) return setError("This file is too large for the tracker (over 900 KB).");
    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      return setError("This file could not be read as JSON. Choose the Quarterly Tracker export file.");
    }
    const p = parseExport(json);
    if ("error" in p) return setError(p.error);
    setPreview(p);
  }

  async function confirm(on: number) {
    if (!preview) return;
    setBusy(true);
    setError(null);
    const res = await save(on, preview.doc as unknown as Record<string, unknown>);
    setBusy(false);
    if (res.ok) {
      onImported(preview.doc, res.version);
      const summary = preview.core ? coreToVto(preview.core, () => "").summary : [];
      if (preview.core && importCore && summary.length) {
        // Second, separate step: the business-plan part goes to the Business Plan only if the admin says so.
        setCoreStep({ core: preview.core, summary });
        setPreview(null);
      } else {
        setOpen(false);
        reset();
      }
    } else if (res.kind === "stale") {
      // The screen moves to the newer version, so confirming again replaces that one.
      onStale(res.latest);
      setError(`Someone saved the tracker while you were importing (now version ${res.latest.version}). Confirm again to replace that version; it stays in History.`);
    } else setError(res.message);
  }

  async function saveCore() {
    if (!coreStep || !importCore) return;
    setBusy(true);
    setError(null);
    const res = await importCore(coreStep.core);
    setBusy(false);
    if (res.ok) setCoreStep({ ...coreStep, done: res.changed });
    else setError(res.message);
  }

  if (coreStep) {
    return (
      <>
        <Button variant="outline" onClick={() => (reset(), setOpen(true))}>
          Import from Quarterly Tracker export
        </Button>
        <Modal
          open={open}
          onClose={() => (setOpen(false), reset())}
          title={coreStep.done ? "Business Plan updated" : "Also update the Business Plan?"}
          footer={
            coreStep.done ? (
              <Button variant="primary" onClick={() => (setOpen(false), reset())}>
                Done
              </Button>
            ) : (
              <>
                <Button onClick={() => (setOpen(false), reset())}>Skip</Button>
                <Button variant="primary" disabled={busy} onClick={saveCore}>
                  {busy ? "Updating…" : "Update the Business Plan"}
                </Button>
              </>
            )
          }
        >
          <div className="flex flex-col gap-3 text-sm" data-testid="core-step">
            <p className="m-0 font-semibold text-[#1b5e2a]">The tracker was imported.</p>
            {coreStep.done ? (
              <p className="m-0">{`Updated on the Business Plan: ${coreStep.done.join(", ")}. The previous version is in the Leadership L10's History.`}</p>
            ) : (
              <>
                <p className="m-0">The file also has the business plan. These parts would replace what the Business Plan page shows now:</p>
                <ul className="m-0 list-disc pl-5">
                  {coreStep.summary.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <p className="m-0 rounded-lg bg-sunny px-3 py-2">This saves one new version of the Leadership L10&apos;s document (only these fields change; rocks, issues and everything else stay). The current version stays in its History.</p>
              </>
            )}
            {error && (
              <p role="alert" className="m-0 font-semibold text-warn-ink">
                {error}
              </p>
            )}
          </div>
        </Modal>
      </>
    );
  }

  return (
    <>
      <Button variant="outline" onClick={() => (reset(), setOpen(true))}>
        Import from Quarterly Tracker export
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Import from the Quarterly Tracker"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!preview || busy} onClick={() => confirm(version)}>
              {busy ? "Importing…" : "Replace the tracker with this file"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          <label className="flex flex-col gap-1.5 font-semibold">
            The export file (.json)
            <input type="file" accept="application/json,.json" className="text-sm" onChange={(e) => read(e.target.files?.[0])} />
          </label>
          <p className="m-0 text-xs text-muted">The file is read in this browser only. Nothing is saved until you confirm.</p>
          {error && (
            <p role="alert" className="m-0 font-semibold text-warn-ink">
              {error}
            </p>
          )}
          {preview && (
            <div className="flex flex-col gap-2" data-testid="import-preview">
              <p className="m-0">
                <b>{fileName}</b> contains:
              </p>
              <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-0.5 p-0">
                {preview.counts.map((c) => (
                  <li key={c.label} className="flex justify-between gap-2">
                    <span>{c.label}</span>
                    <b className="font-mono tabular-nums">{c.count}</b>
                  </li>
                ))}
              </ul>
              {preview.warnings.length > 0 && (
                <ul className="m-0 list-disc pl-5 text-xs text-warn-ink">
                  {preview.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <p className="m-0 rounded-lg bg-sunny px-3 py-2">
                {version > 0 ? `This replaces everything in the tracker. The current version (${version}) stays in History and can be restored.` : "This fills the empty tracker. It can be undone from History."}
              </p>
              {preview.core && <p className="m-0 text-xs text-muted">The business-plan part of the file (vision, mission, values, marketing by brand) is offered next, as a separate step for the Business Plan page.</p>}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
