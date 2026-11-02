"use client";

import { useState, useTransition } from "react";
import { STATUS_LABEL } from "@/lib/salon/discrepancies";
import { ROW_KINDS, validateComputedGaps, validateDiscrepancyAction, validateStaleYear, type DiscrepancyAction, type EditError } from "@/lib/salon/edit";
import { gapItems, type GapItem } from "@/lib/salon/live-gaps";
import type { Discrepancy, RowMeta, Salon, SalonDataset } from "@/lib/salon/types";
import { addRow, removeRow, resolveDiscrepancy, updateSetting } from "./actions";
import { EditableField, LastEdited } from "./edit-ui";
import { explainFailure } from "./explain-failure";
import { AddRow, RemovedRows, RowEditor } from "./row-edit";
import { useSalon } from "./SalonDetailsApp";

function ErrorLine({ error }: { error: EditError | null }) {
  if (!error) return null;
  return (
    <div className="ed-error" role="alert" data-testid="edit-error" data-kind={error.kind} style={{ marginLeft: 0 }}>
      <span data-testid={error.kind === "conflict" ? "conflict-message" : undefined}>{error.message}</span>
    </div>
  );
}

const when = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" }) : "";
};

/** "Mark resolved" for a finding nobody can recompute; a note saying why is required. */
export function MarkResolved({ code, gap }: { code: string; gap: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  const save = () => {
    const values = { gap, note: note.trim() };
    const invalid = ROW_KINDS.gapResolution.validateAdd(values);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    start(async () => {
      try {
        const r = await addRow({ kind: "gapResolution", code, values });
        if (r.ok) setOpen(false);
        else setError(r.error);
      } catch {
        setError(await explainFailure());
      }
    });
  };
  if (!open) {
    return (
      <button type="button" className="ed-cancel" data-testid="gap-resolve-open" onClick={() => setOpen(true)} style={{ marginLeft: 8 }}>
        Mark resolved
      </button>
    );
  }
  return (
    <form
      className="ed-form"
      data-testid="gap-resolve-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      style={{ marginTop: 6 }}
    >
      <textarea data-testid="gap-resolve-note" aria-label="Why is this resolved?" placeholder="Why is this resolved? (required)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} disabled={pending} />
      <button type="submit" className="ed-save" data-testid="gap-resolve-save" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
      <button type="button" className="ed-cancel" data-testid="gap-resolve-cancel" disabled={pending} onClick={() => { setOpen(false); setError(null); }}>
        Cancel
      </button>
      <ErrorLine error={error} />
    </form>
  );
}

/** Edit-mode tools under the salon's gap list: typed notes, and the findings already resolved. */
export function GapEditor({ s, data, items }: { s: Salon; data: SalonDataset; items: GapItem[] }) {
  const notes = data.gapctx?.notes?.[s.code] ?? [];
  const [reopenError, setReopenError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  const resolved = data.gapctx?.resolved?.[s.code] ?? [];
  return (
    <div className="card" data-hub-addition="" data-testid="gap-editor" style={{ marginTop: 18 }}>
      <h3>Edit data gaps</h3>
      <div className="note" style={{ marginTop: 0 }}>
        Most gaps are worked out from the data and go away when it is fixed. Add a note for anything else; mark a finding resolved when it no longer applies.
      </div>
      <div style={{ margin: "8px 0" }}>
        <AddRow def={ROW_KINDS.gapNote} code={s.code} required={["text"]} />
      </div>
      <ul className="ed-history-list">
        {items
          .filter((g) => g.kind === "typed" && g.noteId)
          .map((g) => {
            const meta = data.meta?.manual_gap_notes?.[g.noteId!];
            return meta ? (
              <li key={g.noteId}>
                <details>
                  <summary data-testid={`gapNote-${g.noteId}-summary`}>{g.text}</summary>
                  <RowEditor def={ROW_KINDS.gapNote} id={g.noteId!} meta={meta} initialOf={() => g.text} shownOf={() => g.text} />
                </details>
              </li>
            ) : null;
          })}
      </ul>
      {notes.length === 0 ? <div className="ed-hint">No typed notes for this salon.</div> : null}
      <RemovedRows def={ROW_KINDS.gapNote} code={s.code} count={notes.length} />
      {resolved.length ? (
        <>
          <h4 className="ed-group">Resolved findings</h4>
          <ul className="ed-history-list" data-testid="gap-resolved-list">
            {resolved.map((r) => {
              const meta: RowMeta | undefined = data.meta?.gap_resolutions?.[r.id];
              return (
                <li key={r.id} className="ed-history-change" data-testid="gap-resolved-entry" data-row={r.id}>
                  <span className="ed-value">
                    {r.gap} <span className="ed-hint">— {r.note}</span>
                  </span>
                  {meta ? (
                    <button
                      type="button"
                      className="ed-cancel"
                      data-testid="gap-reopen"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          try {
                            const res = await removeRow({ kind: "gapResolution", id: r.id, expectedVersion: meta.version });
                            setReopenError(res.ok ? null : res.error);
                          } catch {
                            setReopenError(await explainFailure());
                          }
                        })
                      }
                    >
                      Reopen
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <ErrorLine error={reopenError} />
        </>
      ) : null}
      <RemovedRows def={ROW_KINDS.gapResolution} code={s.code} count={resolved.length} />
    </div>
  );
}

/** Findings already marked resolved, visible to everyone: what, why, who and when. */
export function ResolvedFindings({ s }: { s: Salon }) {
  const { data, names } = useSalon();
  const resolved = data.gapctx?.resolved?.[s.code] ?? [];
  if (!resolved.length) return null;
  return (
    <details className="more" data-hub-addition="" data-testid="gap-resolved-public" style={{ marginTop: 14, maxWidth: 820 }}>
      <summary>Resolved findings ({resolved.length})</summary>
      <ol>
        {resolved.map((r) => (
          <li key={r.id}>
            {r.gap}
            <div className="ed-hint">
              Resolved by {(r.by && names[r.by]) || "a teammate"}
              {when(r.at) ? ` · ${when(r.at)}` : ""}: {r.note}
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Confirm newer / Keep original / Mark disputed (or Reopen a closed item), each with a required note. */
export function RegisterActions({ d }: { d: Discrepancy }) {
  const { data, editMode, names } = useSalon();
  const meta = data.meta?.discrepancies?.[d.id];
  const closed = d.status === "confirmed" || d.status === "resolved";
  const info = data.gapctx?.discrepancies?.[d.id];
  const [action, setAction] = useState<DiscrepancyAction | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  if (!editMode && !info) return null;

  const run = () => {
    if (!action || !meta) return;
    const invalid = validateDiscrepancyAction(action, note);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    start(async () => {
      try {
        const r = await resolveDiscrepancy({ id: d.id, expectedVersion: meta.version, action, note });
        if (r.ok) {
          setAction(null);
          setNote("");
        } else setError(r.error);
      } catch {
        setError(await explainFailure());
      }
    });
  };
  const choose = (a: DiscrepancyAction) => {
    setAction(a);
    setError(null);
  };
  return (
    <div data-testid={`register-${d.id}`} style={{ marginTop: 8 }}>
      {info?.note ? (
        <div className="ed-hint" data-testid={`register-${d.id}-note`}>
          {STATUS_LABEL[d.status]}
          {info.by ? ` by ${names[info.by] || "a teammate"}` : ""}
          {when(info.at) ? ` · ${when(info.at)}` : ""}: {info.note}
        </div>
      ) : null}
      {editMode && meta ? (
        <>
          {!action ? (
            <div className="ed-toolbar">
              {closed ? (
                <button type="button" className="ed-cancel" data-testid={`register-${d.id}-reopen`} onClick={() => choose("reopen")}>
                  Reopen
                </button>
              ) : (
                <>
                  <button type="button" className="ed-save" data-testid={`register-${d.id}-confirm_newer`} onClick={() => choose("confirm_newer")}>
                    Confirm newer
                  </button>
                  <button type="button" className="ed-cancel" data-testid={`register-${d.id}-keep_original`} onClick={() => choose("keep_original")}>
                    Keep original
                  </button>
                  {d.status !== "disputed" ? (
                    <button type="button" className="ed-cancel" data-testid={`register-${d.id}-mark_disputed`} onClick={() => choose("mark_disputed")}>
                      Mark disputed
                    </button>
                  ) : null}
                </>
              )}
            </div>
          ) : (
            <form
              className="ed-form"
              data-testid={`register-${d.id}-form`}
              onSubmit={(e) => {
                e.preventDefault();
                run();
              }}
            >
              <textarea data-testid={`register-${d.id}-note-input`} aria-label="Note" placeholder="Note (required)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} disabled={pending} autoFocus />
              <button type="submit" className="ed-save" data-testid={`register-${d.id}-save`} disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </button>
              <button type="button" className="ed-cancel" data-testid={`register-${d.id}-cancel`} disabled={pending} onClick={() => setAction(null)}>
                Cancel
              </button>
            </form>
          )}
          <ErrorLine error={error} />
        </>
      ) : null}
    </div>
  );
}

/** The stale-year setting (administrators only): a sheet dated in another year is reported as out of date. */
export function StaleYearSetting() {
  const { data, isAdmin, editMode } = useSalon();
  if (!isAdmin || !editMode) return null;
  const meta = data.meta?.settings?.stale_year;
  const year = data.gapctx?.settings?.stale_year ?? "2026";
  if (!meta) return null;
  return (
    <div className="card" data-hub-addition="" data-testid="stale-year-setting" style={{ marginBottom: 18, maxWidth: 820 }}>
      <h3>Stale-sheet year</h3>
      <div className="note" style={{ marginTop: 0 }}>
        A salon sheet whose date does not end in this year gets a &quot;Sheet last updated&quot; gap. Only an administrator can change it.
      </div>
      <EditableField
        testPrefix="setting-stale_year"
        field={{ key: "value", column: "stale_year", label: "Year", kind: "text", hint: "Like 2026" }}
        initial={year}
        shown={year}
        version={meta.version}
        validate={(changes) => validateStaleYear(changes.stale_year)}
        save={(expectedVersion, changes) => updateSetting({ key: "stale_year", expectedVersion, value: String(changes.stale_year) })}
      />
      <LastEdited id="stale_year" meta={meta} />
    </div>
  );
}

/** The rule-based gaps switch (administrators only). Off, the Gaps tabs list exactly what the published page lists. */
export function ComputedGapsSetting() {
  const { data, isAdmin, editMode } = useSalon();
  if (!isAdmin || !editMode) return null;
  const meta = data.meta?.settings?.computed_gaps;
  const mode = data.gapctx?.settings?.computed_gaps === "on" ? "on" : "off";
  if (!meta) return null;
  return (
    <div className="card" data-hub-addition="" data-testid="computed-gaps-setting" style={{ marginBottom: 18, maxWidth: 820 }}>
      <h3>Rule-based gaps</h3>
      <div className="note" style={{ marginTop: 0 }}>
        Off (the default): the Gaps tabs list the gaps from the published page, plus notes typed here, minus those marked resolved. On: gaps are also worked out
        from the data as it is now (for example empty rooms, missing square footage, an old sheet date) and go away when fixed. Only an administrator can change it.
      </div>
      <EditableField
        testPrefix="setting-computed_gaps"
        field={{ key: "value", column: "computed_gaps", label: "Rule-based gaps", kind: "select" }}
        options={[
          { value: "off", label: "Off" },
          { value: "on", label: "On" },
        ]}
        initial={mode}
        shown={mode === "on" ? "On" : "Off"}
        version={meta.version}
        validate={(changes) => validateComputedGaps(changes.computed_gaps)}
        save={(expectedVersion, changes) => updateSetting({ key: "computed_gaps", expectedVersion, value: String(changes.computed_gaps) })}
      />
      <LastEdited id="computed_gaps" meta={meta} />
    </div>
  );
}

export { gapItems };
