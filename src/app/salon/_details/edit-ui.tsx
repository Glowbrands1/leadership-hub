"use client";

import { useState, useTransition } from "react";
import { parseInput, parseLamps, type EditError, type EditResult, type FieldDef } from "@/lib/salon/edit";
import type { RowMeta } from "@/lib/salon/types";
import { explainFailure } from "./explain-failure";
import { HistoryPanel } from "./history-ui";
import { useSalon } from "./SalonDetailsApp";

/** The Edit switch. Rendered for editors only; viewers never get the button. */
const SALON_HINT =
  "Use the pencil beside a value. Age and status are worked out automatically. Editable: salon facts and TVs, HVAC, Equipment, Safety & Systems and Floor Plan rooms. Leases are edited in Leases → STC Lease Book.";

/** hint: what this page lets you edit (the STC Lease Book passes its own). */
export function EditToggle({ hint = SALON_HINT }: { hint?: string } = {}) {
  const { canEdit, isAdmin, filesEnabled, editMode, setEditMode } = useSalon();
  if (!canEdit) return null;
  return (
    <div className="ed-bar" data-hub-addition="">
      <button type="button" className={`ed-toggle${editMode ? " on" : ""}`} data-testid="edit-toggle" aria-pressed={editMode} onClick={() => setEditMode(!editMode)}>
        {editMode ? "Done editing" : "Edit"}
      </button>
      {editMode ? <span className="ed-hint">{hint}</span> : null}
      {editMode && isAdmin && filesEnabled ? (
        <a className="ed-cancel" href="/salon/import" data-testid="import-link" style={{ marginLeft: 8, textDecoration: "none" }}>
          Import source data →
        </a>
      ) : null}
    </div>
  );
}

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
};

/** Who changed this row last, for everyone who can see it (only rows that were edited here). */
export function LastEdited({ id, meta }: { id: string; meta: RowMeta | undefined }) {
  const { names } = useSalon();
  if (!meta || meta.origin !== "manual" || !meta.updated_at) return null;
  const who = (meta.updated_by && names[meta.updated_by]) || "a teammate";
  return (
    <div className="ed-last" data-testid="last-edited-by" data-row={id}>
      Last edited by {who}
      {when(meta.updated_at) ? ` · ${when(meta.updated_at)}` : ""}
    </div>
  );
}

/** One field: its value, a pencil, and while open an input with Save and Cancel. */
export function EditableField({
  testPrefix,
  field,
  initial,
  shown,
  version,
  validate,
  save,
  history,
  options,
}: {
  /** e.g. "hvac-<row id>" or "salon-<code>"; test ids are <prefix>-<field key>-edit/-input/-save/-cancel. */
  testPrefix: string;
  field: FieldDef;
  initial: string | boolean;
  shown: string;
  version: number;
  validate: (changes: Record<string, unknown>) => EditError | null;
  save: (expectedVersion: number, changes: Record<string, unknown>) => Promise<EditResult>;
  /** Where this field's history lives; editors get a History button beside the pencil. */
  history?: { table: string; rowId: string };
  /** For a select field: the choices. */
  options?: { value: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState<string | boolean>("");
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  const tid = `${testPrefix}-${field.key}`;

  const begin = () => {
    setDraft(initial);
    setError(null);
    setOpen(true);
  };
  const cancel = () => {
    setOpen(false);
    setError(null);
  };
  const submit = () => {
    const changes = { [field.column]: parseInput(field, draft) };
    const invalid = validate(changes);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    start(async () => {
      let result: EditResult;
      try {
        result = await save(version, changes);
      } catch {
        setError(await explainFailure());
        return;
      }
      if (result.ok) setOpen(false);
      else setError(result.error);
    });
  };

  return (
    <div className="ed-field" data-testid={`${tid}-row`}>
      <span className="ed-label">{field.label}</span>
      {open ? (
        <form
          className="ed-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {field.kind === "boolean" ? (
            <input type="checkbox" data-testid={`${tid}-input`} aria-label={field.label} checked={draft === true} onChange={(e) => setDraft(e.target.checked)} disabled={pending} />
          ) : field.kind === "select" ? (
            <select data-testid={`${tid}-input`} aria-label={field.label} value={String(draft)} onChange={(e) => setDraft(e.target.value)} disabled={pending}>
              {!(options ?? []).some((o) => o.value === String(draft)) ? <option value={String(draft)}>{String(draft) || "—"}</option> : null}
              {(options ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : field.kind === "lines" || field.kind === "textarea" || field.kind === "lamps" ? (
            <textarea
              data-testid={`${tid}-input`}
              aria-label={field.label}
              aria-invalid={error ? true : undefined}
              value={String(draft)}
              placeholder={field.hint}
              rows={field.kind === "lamps" ? 8 : 3}
              onChange={(e) => setDraft(e.target.value)}
              disabled={pending}
            />
          ) : (
            <input
              type="text"
              data-testid={`${tid}-input`}
              aria-label={field.label}
              aria-invalid={error ? true : undefined}
              value={String(draft)}
              placeholder={field.hint}
              onChange={(e) => setDraft(e.target.value)}
              disabled={pending}
              autoFocus
            />
          )}
          <button type="submit" className="ed-save" data-testid={`${tid}-save`} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
          <button type="button" className="ed-cancel" data-testid={`${tid}-cancel`} onClick={cancel} disabled={pending}>
            Cancel
          </button>
        </form>
      ) : (
        <>
          <span className="ed-value">{shown}</span>
          <button type="button" className="ed-pencil" data-testid={`${tid}-edit`} aria-label={`Edit ${field.label}`} onClick={begin}>
            ✎
          </button>
          {history ? (
            <button type="button" className="ed-pencil" data-testid={`${tid}-history`} aria-label={`History of ${field.label}`} aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
              History
            </button>
          ) : null}
        </>
      )}
      {showHistory && history ? (
        <div className="ed-history-wrap">
          <HistoryPanel
            table={history.table}
            rowId={history.rowId}
            version={version}
            columns={[field.column]}
            labels={{ [field.column]: field.label }}
            current={{ [field.column]: field.kind === "boolean" ? initial === true : field.kind === "lines" ? String(initial).split("\n").filter(Boolean) : field.kind === "lamps" ? parseLamps(String(initial)) : initial }}
            onClose={() => setShowHistory(false)}
          />
        </div>
      ) : null}
      {error ? (
        <div className="ed-error" role="alert" data-testid="edit-error" data-kind={error.kind}>
          <span data-testid={error.kind === "conflict" ? "conflict-message" : undefined}>{error.message}</span>
        </div>
      ) : null}
    </div>
  );
}
