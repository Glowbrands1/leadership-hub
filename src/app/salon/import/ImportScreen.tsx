"use client";

import { useEffect, useState, useTransition } from "react";
import type { EditError } from "@/lib/salon/edit";
import {
  OP_LABELS,
  TABLE_LABELS,
  applyCounts,
  blockedNotSkipped,
  clearingCols,
  defaultChoices,
  groupOf,
  skipClearing,
  skipWhere,
  tableCounts,
  showValue,
  undecidedConflicts,
  validateCandidateText,
  type ImportBatch,
  type ImportChoices,
  type ImportItem,
  type ImportOp,
  type ImportPreview,
  type Side,
} from "@/lib/salon/import";
import { SOURCE_ACCEPT, SOURCE_LABELS, sourceKind, validateSourceFiles } from "@/lib/salon/sources";
import { applyImport, listImports, prepareSourceUploads, previewImport, rebuildPreview, undoImport } from "../_details/actions";
import { explainFailure } from "../_details/explain-failure";

const COUNT_ORDER: ImportOp[] = ["add", "update", "conflict", "remove", "conflict_remove", "kept_removed", "snapshot"];
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
};

function Problem({ error }: { error: EditError | null }) {
  if (!error) return null;
  return (
    <div className="ed-error" role="alert" data-testid="imp-error" data-kind={error.kind} style={{ marginLeft: 0 }}>
      {error.message}
    </div>
  );
}

function Counts({ counts }: { counts: Partial<Record<ImportOp, number>> }) {
  const shown = COUNT_ORDER.filter((op) => counts[op]);
  if (!shown.length) return <span className="ed-hint">nothing</span>;
  return (
    <>
      {shown.map((op, i) => (
        <span key={op} data-testid={`imp-count-${op}`}>
          {i ? " · " : ""}
          <b>{counts[op]}</b> {OP_LABELS[op].toLowerCase()}
        </span>
      ))}
    </>
  );
}

function Fields({ it, choices, setChoice }: { it: ImportItem; choices: ImportChoices; setChoice: (item: string, col: string, side: Side) => void }) {
  if (it.op === "add" || it.op === "kept_removed") {
    const data = (it.cols[0]?.cand ?? {}) as Record<string, unknown>;
    return (
      <dl className="imp-kv">
        {Object.entries(data).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{showValue(v)}</dd>
          </div>
        ))}
      </dl>
    );
  }
  if (it.op === "remove" || it.op === "conflict_remove") {
    const data = (it.cols[0]?.cur ?? {}) as Record<string, unknown>;
    return (
      <>
        <dl className="imp-kv">
          {Object.entries(data).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{showValue(v)}</dd>
            </div>
          ))}
        </dl>
        {it.op === "conflict_remove" ? (
          <fieldset className="imp-choice">
            <legend>The source no longer has this record, but it was edited here.</legend>
            {(["hub", "source"] as const).map((side) => (
              <label key={side}>
                <input type="radio" name={`c-${it.item}`} data-testid={`imp-choice-${it.item}-*-${side}`} checked={choices[it.item] === side} onChange={() => setChoice(it.item, "*", side)} />{" "}
                {side === "hub" ? "Keep it" : "Remove it"}
              </label>
            ))}
          </fieldset>
        ) : null}
      </>
    );
  }
  return (
    <table className="imp-cols">
      <thead>
        <tr>
          <th>Field</th>
          <th>Source before</th>
          <th>Hub now</th>
          <th>New source</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {it.cols.map((c) => {
          const chosen = choices[it.item];
          const side = typeof chosen === "string" ? chosen : chosen?.[c.col];
          return (
            <tr key={c.col} data-st={c.st}>
              <td>{c.col}</td>
              <td>{showValue(c.base)}</td>
              <td>{showValue(c.cur)}</td>
              <td>{c.in_cand === false ? "(removed)" : showValue(c.cand)}</td>
              <td>
                {c.st !== "same" ? (
                  <span className="imp-choice">
                    {(["hub", "source"] as const).map((s) => (
                      <label key={s}>
                        <input type="radio" name={`c-${it.item}-${c.col}`} data-testid={`imp-choice-${it.item}-${c.col}-${s}`} checked={(side ?? (c.st === "conflict" ? undefined : "source")) === s} onChange={() => setChoice(it.item, c.col, s)} />{" "}
                        {s === "hub" ? "Keep Hub" : "Take source"}
                      </label>
                    ))}
                  </span>
                ) : (
                  <span className="ed-hint">already the same</span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function ImportScreen() {
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [choices, setChoices] = useState<ImportChoices>({});
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<EditError | null>(null);
  const [result, setResult] = useState<{ batch: string; changes: Record<string, Partial<Record<string, number>>> } | null>(null);
  const [batches, setBatches] = useState<ImportBatch[] | null>(null);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [undoError, setUndoError] = useState<EditError | null>(null);
  const [tick, setTick] = useState(0);
  const [pending, start] = useTransition();
  const [sources, setSources] = useState<File[]>([]);
  const [rebuilding, setRebuilding] = useState("");

  useEffect(() => {
    let live = true;
    listImports().then(
      (r) => {
        if (live && r.ok) setBatches(r.data);
        else if (live && !r.ok) setUndoError(r.error);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [tick]);

  const setChoice = (item: string, col: string, side: Side) =>
    setChoices((c) => {
      if (col === "*") return { ...c, [item]: side };
      const cur = c[item];
      const base = cur && typeof cur === "object" ? cur : {};
      return { ...c, [item]: { ...base, [col]: side } };
    });

  const review = () => {
    if (text === null) return;
    const bad = validateCandidateText(text);
    if (bad) {
      setError(bad);
      return;
    }
    start(async () => {
      setError(null);
      setResult(null);
      setConfirming(false);
      try {
        const r = await previewImport({ text });
        if (!r.ok) {
          setError(r.error);
          return;
        }
        setPreview(r.data);
        setChoices(defaultChoices(r.data.items));
      } catch {
        setError(await explainFailure());
      }
    });
  };

  const rebuild = () => {
    const bad = validateSourceFiles(sources.map((f) => ({ name: f.name, size: f.size })));
    if (bad) {
      setError(bad);
      return;
    }
    start(async () => {
      setError(null);
      setResult(null);
      setConfirming(false);
      try {
        setRebuilding("Uploading the files…");
        const prep = await prepareSourceUploads({ files: sources.map((f) => ({ name: f.name, size: f.size })) });
        if (!prep.ok) {
          setError(prep.error);
          return;
        }
        for (const target of prep.data) {
          const file = sources.find((f) => f.name === target.name)!;
          const body = new FormData();
          body.append("cacheControl", "3600");
          body.append("", new Blob([file], { type: target.contentType }));
          const res = await fetch(target.signedUrl, { method: "PUT", body, headers: { "x-upsert": "false" } });
          if (!res.ok) {
            setError({
              kind: res.status === 401 || res.status === 403 ? "forbidden" : res.status === 413 ? "validation" : "unavailable",
              message: res.status === 413 ? `${file.name} is too large (at most 25 MB)` : res.status === 401 || res.status === 403 ? "Only a Leadership Hub administrator can import source data." : `${file.name} could not be uploaded. Nothing was changed; try again in a moment.`,
            });
            return;
          }
        }
        setRebuilding("Reading the files…");
        const r = await rebuildPreview({ paths: prep.data.map((t) => t.path) });
        if (!r.ok) {
          setError(r.error);
          return;
        }
        setPreview(r.data);
        setChoices(defaultChoices(r.data.items));
      } catch {
        setError(await explainFailure());
      } finally {
        setRebuilding("");
      }
    });
  };

  const items = preview?.items ?? [];
  const undecided = undecidedConflicts(items, choices);
  const blocked = blockedNotSkipped(items, choices);
  const counts = applyCounts(items, choices);
  const total = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
  const ready = preview !== null && undecided === 0 && blocked === 0 && note.trim() !== "" && total > 0;

  const apply = () =>
    start(async () => {
      if (!preview) return;
      setError(null);
      try {
        const r = await applyImport({ review: preview.review, choices, note });
        if (!r.ok) {
          setError(r.error);
          setConfirming(false);
          return;
        }
        setResult(r.data);
        setPreview(null);
        setConfirming(false);
        setNote("");
        setTick((n) => n + 1);
      } catch {
        setError(await explainFailure());
      }
    });

  const undo = (batch: string, onlyUntouched: boolean) =>
    start(async () => {
      setUndoError(null);
      try {
        const r = await undoImport({ batch, onlyUntouched });
        if (!r.ok) {
          setUndoError(r.error);
          return;
        }
        setUndoing(null);
        setTick((n) => n + 1);
      } catch {
        setUndoError(await explainFailure());
      }
    });

  const byTable = new Map<string, ImportItem[]>();
  for (const it of items) byTable.set(it.table, [...(byTable.get(it.table) ?? []), it]);

  const renderItem = (it: ImportItem) => (
    <div key={it.item} className="card imp-item" data-testid={`imp-item-${it.item}`} data-op={it.op} style={{ margin: "8px 0" }}>
      <div className="imp-head">
        <b>{it.key}</b> <span className={`imp-op imp-op-${it.op}`}>{OP_LABELS[it.op]}</span>
        {it.op !== "kept_removed" && it.op !== "snapshot" ? (
          <label className="imp-skip">
            <input
              type="checkbox"
              data-testid={`imp-skip-${it.item}`}
              checked={choices[it.item] === "skip"}
              onChange={(e) =>
                setChoices((c) => {
                  const { [it.item]: _drop, ...rest } = c;
                  void _drop;
                  return e.target.checked ? { ...rest, [it.item]: "skip" } : rest;
                })
              }
            />{" "}
            Skip this record
          </label>
        ) : null}
      </div>
      {it.problems.map((p, i) => (
        <div key={i} className="ed-error" style={{ marginLeft: 0 }}>
          {p.col}: {p.message}
        </div>
      ))}
      {choices[it.item] === "skip" ? <div className="ed-hint">Skipped: this record stays as it is.</div> : <Fields it={it} choices={choices} setChoice={setChoice} />}
    </div>
  );

  return (
    <div data-testid="import-screen" className="imp">
      <h2>Import source data</h2>
      <p className="ed-hint">
        Run the source parser on the Excel and CSV files, then choose the dataset file it wrote. Nothing changes until you apply: you review every difference first, and an applied import can be
        undone in one step.
      </p>
      <div className="card" style={{ maxWidth: 900 }}>
        <h3>1 · Choose the dataset file</h3>
        <input
          type="file"
          accept=".json,application/json"
          data-testid="imp-file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            setPreview(null);
            setResult(null);
            setError(null);
            if (!f) {
              setText(null);
              return;
            }
            setFileName(f.name);
            setText(await f.text());
          }}
        />{" "}
        <button type="button" className="ed-save" data-testid="imp-review" disabled={text === null || pending} onClick={review}>
          {pending && !preview ? "Reviewing…" : "Review changes"}
        </button>
        {fileName && text !== null ? <div className="ed-hint">{fileName}</div> : null}
        <Problem error={error} />
      </div>

      <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-rebuild">
        <h3>Or rebuild from the Excel and CSV files</h3>
        <p className="ed-hint">Choose the source files together: {Object.values(SOURCE_LABELS).join(", ")}. They are read on the server with Marissa&apos;s own scripts, then reviewed below like a dataset file.</p>
        <input
          type="file"
          multiple
          accept={SOURCE_ACCEPT}
          data-testid="imp-sources"
          onChange={(e) => {
            setSources(Array.from(e.target.files ?? []));
            setPreview(null);
            setError(null);
          }}
        />{" "}
        <button type="button" className="ed-save" data-testid="imp-rebuild-go" disabled={sources.length === 0 || pending} onClick={rebuild}>
          {rebuilding || "Rebuild and review"}
        </button>
        {sources.length ? (
          <ul className="doclist" data-testid="imp-source-list">
            {sources.map((f) => (
              <li key={f.name}>
                {f.name} <span className="ed-hint">· {sourceKind(f.name) ? SOURCE_LABELS[sourceKind(f.name)!] : "not a source file"}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {preview ? (
        <>
          <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-summary">
            <h3>2 · What would change</h3>
            <p>
              <Counts counts={preview.summary.ops} />
            </p>
            {preview.summary.conflicts ? <p data-testid="imp-conflicts">{preview.summary.conflicts} records need a decision (the Hub and the source both changed them).</p> : null}
            {preview.summary.blocked ? <p className="ed-hint">{preview.summary.blocked} records do not pass the edit rules; skip them or fix the source.</p> : null}
            {preview.summary.missingSalons.length ? <p className="ed-hint">Not in this upload and left alone: {preview.summary.missingSalons.join(", ")}.</p> : null}
            {!preview.summary.documentsCompared ? <p className="ed-hint">Lease document names were not in this upload and were not compared.</p> : null}
            <table className="imp-cols">
              <tbody>
                {Object.entries(preview.summary.byTable).map(([t, c]) => (
                  <tr key={t}>
                    <td>{TABLE_LABELS[t] ?? t}</td>
                    <td>
                      <Counts counts={c} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-bulk">
            <h3>Choose what to take</h3>
            <p className="ed-hint">Changes that would clear a value the Hub shows, remove a record, or add stored data-gap findings start out skipped, because a source can be older than the Hub. Change any of them below.</p>
            <button type="button" className="ed-cancel" data-testid="imp-skip-all" onClick={() => setChoices((c) => skipWhere(items, c, () => true))}>
              Skip all
            </button>{" "}
            <button type="button" className="ed-cancel" data-testid="imp-skip-clearing" onClick={() => setChoices((c) => skipClearing(items, c))}>
              Skip every change that would clear a value
            </button>{" "}
            <button type="button" className="ed-cancel" data-testid="imp-reset" onClick={() => setChoices(defaultChoices(items))}>
              Back to the safe defaults
            </button>{" "}
            <button type="button" className="ed-cancel" data-testid="imp-take-all" onClick={() => setChoices({})}>
              Take everything (conflicts still need a side)
            </button>
            <div style={{ marginTop: 6 }}>
              {Object.entries(preview.summary.bySalon).map(([code, n]) => (
                <button key={code} type="button" className="ed-cancel" data-testid={`imp-skip-salon-${code}`} style={{ margin: "2px 6px 2px 0" }} onClick={() => setChoices((c) => skipWhere(items, c, (it) => (it.salon ?? "(portfolio)") === code))}>
                  Skip {code} ({n})
                </button>
              ))}
            </div>
          </div>

          <div style={{ maxWidth: 900, marginTop: 18 }}>
            {(["clearing", "gaps"] as const).map((g) => {
              const list = items.filter((it) => groupOf(it) === g);
              if (!list.length) return null;
              const values = list.reduce((n, it) => n + (it.op === "remove" || it.op === "conflict_remove" ? 1 : clearingCols(it).length), 0);
              return (
                <details key={g} open data-testid={`imp-group-${g}`} style={{ marginBottom: 10 }}>
                  <summary>
                    <b>{g === "clearing" ? "Would clear or remove what the Hub shows" : "New stored data-gap findings"}</b> · {list.length}
                  </summary>
                  {g === "clearing" ? (
                    <div className="ed-error" style={{ marginLeft: 0 }} data-testid="imp-clearing-warning">
                      This upload would remove {values} values or records the Hub currently shows. They are skipped unless you choose otherwise.
                    </div>
                  ) : (
                    <div className="ed-hint">The published page deliberately lists only some findings. These start out skipped. Findings you add go after the existing ones.</div>
                  )}
                  <button type="button" className="ed-cancel" data-testid={`imp-skip-group-${g}`} onClick={() => setChoices((c) => skipWhere(items, c, (it) => groupOf(it) === g))}>
                    Skip all of these
                  </button>
                  {list.map((it) => renderItem(it))}
                </details>
              );
            })}
            {[...byTable.entries()].map(([t, all]) => {
              const list = all.filter((it) => groupOf(it) === "table");
              if (!list.length) return null;
              const hasDecision = list.some((i) => i.op === "conflict" || i.op === "conflict_remove" || i.problems.length);
              return (
                <details key={t} open={hasDecision} data-testid={`imp-table-${t}`} style={{ marginBottom: 10 }}>
                  <summary>
                    <b>{TABLE_LABELS[t] ?? t}</b> · {list.length}
                  </summary>
                  <button type="button" className="ed-cancel" data-testid={`imp-skip-table-${t}`} onClick={() => setChoices((c) => skipWhere(items, c, (it) => it.table === t))}>
                    Skip the rest of this table
                  </button>
                  {list.map((it) => renderItem(it))}
                </details>
              );
            })}
          </div>

          <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-apply-card">
            <h3>3 · Apply</h3>
            <p data-testid="imp-dryrun">
              Dry run: this would write <Counts counts={counts} />.
              {undecided ? <b> {undecided} conflicts still need a side.</b> : null}
              {blocked ? <b> {blocked} records fail the edit rules (skip them).</b> : null}
            </p>
            <table className="imp-cols" data-testid="imp-apply-tables">
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Will change</th>
                  <th>Skipped</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(tableCounts(items, choices)).map(([t, n]) => (
                  <tr key={t} data-testid={`imp-apply-table-${t}`}>
                    <td>{TABLE_LABELS[t] ?? t}</td>
                    <td>{n.apply}</td>
                    <td>{n.skipped}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <label className="ed-hint" htmlFor="imp-note">
              Why are you importing this? (kept with the batch)
            </label>
            <textarea id="imp-note" data-testid="imp-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} style={{ width: "100%", maxWidth: 600, display: "block" }} />
            {confirming ? (
              <div style={{ marginTop: 8 }}>
                <b>Apply {total} changes as one import?</b>{" "}
                <button type="button" className="ed-save" data-testid="imp-confirm" disabled={pending} onClick={apply}>
                  {pending ? "Applying…" : "Yes, apply"}
                </button>{" "}
                <button type="button" className="ed-cancel" onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="ed-save" data-testid="imp-apply" disabled={!ready || pending} style={{ marginTop: 8 }} onClick={() => setConfirming(true)}>
                Apply import
              </button>
            )}
          </div>
        </>
      ) : null}

      {result ? (
        <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-result">
          <h3>Applied</h3>
          <p>
            The import is saved as one batch with its history. Use <b>Undo</b> below to take it back.
          </p>
        </div>
      ) : null}

      <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-batches">
        <h3>Earlier imports</h3>
        {batches === null ? <div className="ed-hint">Loading…</div> : null}
        {batches?.length === 0 ? <div className="ed-hint">No imports yet.</div> : null}
        {batches?.map((b) => {
          const n = Object.values(b.summary.changes ?? {}).reduce((a, t) => a + Object.values(t).reduce((x, y) => x + (y ?? 0), 0), 0);
          return (
            <div key={b.id} data-testid={`imp-batch-${b.id}`} className="imp-batch">
              <div>
                <b>{when(b.at)}</b> · {b.by ?? "someone"} · {n} changes · {b.note}
                {b.undoneAt ? <span className="ed-hint"> · undone {when(b.undoneAt)}</span> : null}
              </div>
              {!b.undoneAt ? (
                undoing === b.id ? (
                  <div>
                    <b>Undo this whole import?</b>{" "}
                    <button type="button" className="ed-save" data-testid={`imp-undo-confirm-${b.id}`} disabled={pending} onClick={() => undo(b.id, false)}>
                      Yes, undo it
                    </button>{" "}
                    <button type="button" className="ed-cancel" onClick={() => setUndoing(null)}>
                      Cancel
                    </button>
                    {undoError?.kind === "conflict" ? (
                      <div>
                        <button type="button" className="ed-cancel" data-testid={`imp-undo-partial-${b.id}`} disabled={pending} onClick={() => undo(b.id, true)}>
                          Undo only the records nobody changed since
                        </button>
                      </div>
                    ) : null}
                    <Problem error={undoError} />
                  </div>
                ) : (
                  <button type="button" className="ed-cancel" data-testid={`imp-undo-${b.id}`} onClick={() => { setUndoing(b.id); setUndoError(null); }}>
                    Undo this import
                  </button>
                )
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
