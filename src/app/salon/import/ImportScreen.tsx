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
import { SOURCE_ACCEPT, SOURCE_LABELS, SOURCE_REQUIRED, checkSources, validateSourceFiles, type SourceKind } from "@/lib/salon/sources";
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
            <legend>Your files no longer have this, but it was edited in the Hub.</legend>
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
          <th>Before</th>
          <th>In the Hub now</th>
          <th>In your files</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {it.cols.map((c) => {
          const chosen = choices[it.item];
          const side = typeof chosen === "string" ? chosen : chosen?.[c.col];
          return (
            <tr key={c.col} data-st={c.st}>
              <td data-label="Field">
                <b>{c.col}</b>
              </td>
              <td data-label="Before">{showValue(c.base)}</td>
              <td data-label="In the Hub now">{showValue(c.cur)}</td>
              <td data-label="In your files">{c.in_cand === false ? "(removed)" : showValue(c.cand)}</td>
              <td>
                {c.st !== "same" ? (
                  <span className="imp-choice">
                    {(["hub", "source"] as const).map((s) => (
                      <label key={s}>
                        <input type="radio" name={`c-${it.item}-${c.col}`} data-testid={`imp-choice-${it.item}-${c.col}-${s}`} checked={(side ?? (c.st === "conflict" ? undefined : "source")) === s} onChange={() => setChoice(it.item, c.col, s)} />{" "}
                        {s === "hub" ? "Keep the Hub's" : "Use your file's"}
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
  const [doneUndo, setDoneUndo] = useState<"idle" | "asking" | "undone">("idle");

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
        setNote(`Upload ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" })}`);
        setDoneUndo("idle");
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
        setNote(`Upload ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" })}`);
        setDoneUndo("idle");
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
        setDoneUndo("idle");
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

  const undoDone = (onlyUntouched: boolean) =>
    start(async () => {
      if (!result) return;
      setUndoError(null);
      try {
        const r = await undoImport({ batch: result.batch, onlyUntouched });
        if (!r.ok) {
          setUndoError(r.error);
          return;
        }
        setDoneUndo("undone");
        setTick((n) => n + 1);
      } catch {
        setUndoError(await explainFailure());
      }
    });

  const check = checkSources(sources.map((f) => f.name));
  const found = items.filter((it) => it.op !== "snapshot" && it.op !== "kept_removed").length;
  const perTable = tableCounts(items, choices);
  const willChange = Object.values(perTable).reduce((a, t) => a + t.apply, 0);
  const leftAlone = Object.values(perTable).reduce((a, t) => a + t.skipped, 0);
  const decisions = items.filter((it) => it.op === "conflict" || it.op === "conflict_remove");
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

  const chooseGroups = (
    <>
      <div className="card" style={{ maxWidth: 900, marginTop: 10 }} data-testid="imp-bulk">
        <p className="ed-hint">
          The recommended choice leaves alone anything that would blank out something the Hub shows, remove a record, or add stored data-gap notes, because your files can be older than the Hub. Change any of it here.
        </p>
        <button type="button" className="ed-cancel" data-testid="imp-skip-all" onClick={() => setChoices((c) => skipWhere(items, c, () => true))}>
          Leave everything alone
        </button>{" "}
        <button type="button" className="ed-cancel" data-testid="imp-skip-clearing" onClick={() => setChoices((c) => skipClearing(items, c))}>
          Leave alone every change that would blank something out
        </button>{" "}
        <button type="button" className="ed-cancel" data-testid="imp-reset" onClick={() => setChoices(defaultChoices(items))}>
          Back to the recommended choice
        </button>{" "}
        <button type="button" className="ed-cancel" data-testid="imp-take-all" onClick={() => setChoices({})}>
          Use everything from my files (you still decide the ones above)
        </button>
        <div style={{ marginTop: 6 }}>
          {Object.entries(preview?.summary.bySalon ?? {}).map(([code, n]) => (
            <button key={code} type="button" className="ed-cancel" data-testid={`imp-skip-salon-${code}`} style={{ margin: "2px 6px 2px 0" }} onClick={() => setChoices((c) => skipWhere(items, c, (it) => (it.salon ?? "(portfolio)") === code))}>
              Leave {code} alone ({n})
            </button>
          ))}
        </div>
      </div>

      <div style={{ maxWidth: 900, marginTop: 14 }}>
        {(["clearing", "gaps"] as const).map((g) => {
          const list = items.filter((it) => groupOf(it) === g && it.op !== "conflict" && it.op !== "conflict_remove");
          if (!list.length) return null;
          const values = list.reduce((n, it) => n + (it.op === "remove" ? 1 : clearingCols(it).length), 0);
          return (
            <details key={g} open data-testid={`imp-group-${g}`} style={{ marginBottom: 10 }}>
              <summary>
                <b>{g === "clearing" ? "Would blank out or remove what the Hub shows" : "New data-gap notes"}</b> · {list.length}
              </summary>
              {g === "clearing" ? (
                <div className="ed-error" style={{ marginLeft: 0 }} data-testid="imp-clearing-warning">
                  Your files would remove {values} values or records the Hub currently shows. They are left alone unless you choose otherwise.
                </div>
              ) : (
                <div className="ed-hint">The published page lists only some of these on purpose, so they start out left alone. Notes you add go after the existing ones.</div>
              )}
              <button type="button" className="ed-cancel" data-testid={`imp-skip-group-${g}`} onClick={() => setChoices((c) => skipWhere(items, c, (it) => groupOf(it) === g))}>
                Leave all of these alone
              </button>
              {list.map((it) => renderItem(it))}
            </details>
          );
        })}
        {[...byTable.entries()].map(([t, all]) => {
          const list = all.filter((it) => groupOf(it) === "table" && it.op !== "conflict" && it.op !== "conflict_remove");
          if (!list.length) return null;
          return (
            <details key={t} open={list.some((i) => i.problems.length > 0)} data-testid={`imp-table-${t}`} style={{ marginBottom: 10 }}>
              <summary>
                <b>{TABLE_LABELS[t] ?? t}</b> · {list.length}
              </summary>
              <button type="button" className="ed-cancel" data-testid={`imp-skip-table-${t}`} onClick={() => setChoices((c) => skipWhere(items, c, (it) => it.table === t))}>
                Leave the rest of this list alone
              </button>
              {list.map((it) => renderItem(it))}
            </details>
          );
        })}
      </div>
      <table className="imp-cols" data-testid="imp-apply-tables" style={{ maxWidth: 900, marginTop: 10 }}>
        <thead>
          <tr>
            <th>List</th>
            <th>Will change</th>
            <th>Left alone</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(perTable).map(([t, n]) => (
            <tr key={t} data-testid={`imp-apply-table-${t}`}>
              <td data-label="List">{TABLE_LABELS[t] ?? t}</td>
              <td data-label="Will change">{n.apply}</td>
              <td data-label="Left alone">{n.skipped}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  return (
    <div data-testid="import-screen" className="imp">
      <h2>Update Salon Details</h2>
      <p className="ed-hint">
        Choose your latest Excel files. We read them, show you what is different from what the dashboard has now, and nothing changes until you press Apply. You can undo an upload afterwards with one button.
      </p>

      {!result ? (
        <div className="card" style={{ maxWidth: 900 }} data-testid="imp-rebuild">
          <h3>Update Salon Details from your Excel files</h3>
          <p className="ed-hint">Choose all of these files at once (hold Ctrl or Cmd to pick several).</p>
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
          />
          <ul className="imp-checklist" data-testid="imp-checklist">
            {([...SOURCE_REQUIRED, "docs"] as SourceKind[]).map((k) => {
              const name = check.found[k];
              const optional = k === "docs";
              return (
                <li key={k} data-testid={`imp-check-${k}`} data-state={name ? "ok" : optional ? "optional" : "missing"}>
                  {name ? <span aria-hidden="true">✓ </span> : <span aria-hidden="true">{optional ? "○ " : "✗ "}</span>}
                  <b>{SOURCE_LABELS[k]}</b>
                  {name ? <span className="ed-hint"> · {name}</span> : optional ? <span className="ed-hint"> · not chosen (that is fine)</span> : <span> · missing: {SOURCE_LABELS[k]}</span>}
                </li>
              );
            })}
          </ul>
          {check.extra.length ? <p className="ed-hint" data-testid="imp-extra">Not needed (ignored): {check.extra.join(", ")}</p> : null}
          {check.duplicate.length ? <p className="ed-hint">You chose more than one file for: {check.duplicate.map((k) => SOURCE_LABELS[k]).join(", ")}. Choose just one of each.</p> : null}
          <button type="button" className="ed-save" data-testid="imp-rebuild-go" disabled={sources.length === 0 || !check.ok || pending} onClick={rebuild}>
            {rebuilding || "Check my files"}
          </button>
          {!preview ? <Problem error={error} /> : null}
        </div>
      ) : null}

      {!result ? (
        <details data-testid="imp-advanced" style={{ maxWidth: 900, marginTop: 14 }}>
          <summary>Advanced: use a dataset file instead</summary>
          <div className="card" style={{ marginTop: 8 }}>
            <p className="ed-hint">For technical staff: the dataset file written by the source parser.</p>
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
              {pending && !preview ? "Checking…" : "Check this file"}
            </button>
            {fileName && text !== null ? <div className="ed-hint">{fileName}</div> : null}
          </div>
        </details>
      ) : null}

      {preview ? (
        <>
          <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-summary">
            <h3>Here is what we found</h3>
            <p data-testid="imp-found">
              We found <b>{found}</b> {found === 1 ? "change" : "changes"} in your files.
              {leftAlone > 0 ? (
                <>
                  {" "}
                  <b>{leftAlone}</b> {leftAlone === 1 ? "change is" : "changes are"} being left alone to protect edits made in the Hub, and in case your files are older than the dashboard.
                </>
              ) : null}
            </p>
            {preview.summary.missingSalons.length ? <p className="ed-hint">Not in your files, so left exactly as they are: {preview.summary.missingSalons.join(", ")}.</p> : null}
            {!preview.summary.documentsCompared ? <p className="ed-hint">The lease document names were not in your files, so they were not compared.</p> : null}
            <p className="ed-hint" data-testid="imp-counts">
              <Counts counts={preview.summary.ops} />
            </p>
            {preview.summary.blocked ? <p className="ed-hint">{preview.summary.blocked} changes cannot be saved because a value is not allowed (details under &quot;Let me choose&quot;). They are left out until you leave them alone or fix your file.</p> : null}
          </div>

          {decisions.length ? (
            <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-decisions">
              <h3>
                Needs your decision · <span data-testid="imp-conflicts">{decisions.length}</span>
              </h3>
              <p className="ed-hint">Both the Hub and your files changed these. Choose which one should win.</p>
              {decisions.map((it) => renderItem(it))}
            </div>
          ) : null}

          <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-apply-card">
            <h3>Apply</h3>
            <p data-testid="imp-dryrun">
              If you apply the recommended changes, <b>{willChange}</b> {willChange === 1 ? "change is" : "changes are"} made and <b>{leftAlone}</b> left alone.
              {undecided ? <b> Please decide the {undecided} {undecided === 1 ? "item" : "items"} above first.</b> : null}
              {blocked ? <b> {blocked} {blocked === 1 ? "change has" : "changes have"} a value that is not allowed; leave {blocked === 1 ? "it" : "them"} alone under &quot;Let me choose&quot;.</b> : null}
            </p>
            <label className="ed-hint" htmlFor="imp-note">
              Note for the history (you can change it)
            </label>
            <input id="imp-note" data-testid="imp-note" type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} style={{ width: "100%", maxWidth: 480, display: "block" }} />
            {confirming ? (
              <div style={{ marginTop: 8 }}>
                <b>Make {willChange} {willChange === 1 ? "change" : "changes"} now?</b>{" "}
                <button type="button" className="ed-save" data-testid="imp-confirm" disabled={pending} onClick={apply}>
                  {pending ? "Applying…" : "Yes, apply"}
                </button>{" "}
                <button type="button" className="ed-cancel" onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="ed-save imp-primary" data-testid="imp-apply" disabled={!ready || pending} style={{ marginTop: 8 }} onClick={() => setConfirming(true)}>
                Apply recommended changes
              </button>
            )}
            <Problem error={error} />
          </div>

          <details data-testid="imp-choose" style={{ maxWidth: 900, marginTop: 14 }}>
            <summary>Let me choose</summary>
            {chooseGroups}
          </details>
        </>
      ) : null}

      {result ? (
        <div className="card imp-done" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-result">
          {doneUndo === "undone" ? (
            <>
              <h3>The upload was undone.</h3>
              <p>Everything is back the way it was before this upload.</p>
            </>
          ) : (
            <>
              <h3>Done. The dashboard now shows the new data.</h3>
              <p>Nothing is lost: this upload is saved with its history. If something looks wrong, you can undo the whole upload.</p>
              {doneUndo === "asking" ? (
                <div>
                  <b>Undo this whole upload?</b>{" "}
                  <button type="button" className="ed-save" data-testid="imp-undo-now-confirm" disabled={pending} onClick={() => undoDone(false)}>
                    Yes, undo it
                  </button>{" "}
                  <button type="button" className="ed-cancel" onClick={() => setDoneUndo("idle")}>
                    Cancel
                  </button>
                  {undoError?.kind === "conflict" ? (
                    <div>
                      <button type="button" className="ed-cancel" data-testid="imp-undo-now-partial" disabled={pending} onClick={() => undoDone(true)}>
                        Undo only the parts nobody has changed since
                      </button>
                    </div>
                  ) : null}
                  <Problem error={undoError} />
                </div>
              ) : (
                <button type="button" className="ed-save imp-primary" data-testid="imp-undo-now" onClick={() => { setUndoError(null); setDoneUndo("asking"); }}>
                  Undo this upload
                </button>
              )}
            </>
          )}
          <p style={{ marginTop: 12 }}>
            <a href="/salon" data-testid="imp-back">
              ← Back to Salon Details
            </a>
          </p>
        </div>
      ) : null}

      <div className="card" style={{ maxWidth: 900, marginTop: 18 }} data-testid="imp-batches">
        <h3>Earlier uploads</h3>
        {batches === null ? <div className="ed-hint">Loading…</div> : null}
        {batches?.length === 0 ? <div className="ed-hint">No uploads yet.</div> : null}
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
                    <b>Undo this whole upload?</b>{" "}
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
                    Undo this upload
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
