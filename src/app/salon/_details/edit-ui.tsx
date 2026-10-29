"use client";

import { useState, useTransition } from "react";
import { SESSION_EXPIRED_MESSAGE, parseInput, type EditError, type EditResult, type FieldDef } from "@/lib/salon/edit";
import type { RowMeta } from "@/lib/salon/types";
import { HistoryPanel } from "./history-ui";
import { useSalon } from "./SalonDetailsApp";

/** The Edit switch. Rendered for editors only; viewers never get the button. */
export function EditToggle() {
  const { canEdit, editMode, setEditMode } = useSalon();
  if (!canEdit) return null;
  return (
    <div className="ed-bar" data-hub-addition="">
      <button type="button" className={`ed-toggle${editMode ? " on" : ""}`} data-testid="edit-toggle" aria-pressed={editMode} onClick={() => setEditMode(!editMode)}>
        {editMode ? "Done editing" : "Edit"}
      </button>
      {editMode ? <span className="ed-hint">Use the pencil beside a value. Age and status are worked out automatically. Editable so far: Overview facts and TVs, HVAC.</span> : null}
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

/**
 * A failed call to the server has two common causes the browser cannot tell apart: the
 * session ended (the request proxy answers with a redirect to /login) or the server is
 * unreachable. Ask the page itself, without following redirects, to find out which.
 */
async function explainFailure(): Promise<EditError> {
  try {
    const res = await fetch(window.location.href, { method: "HEAD", redirect: "manual", credentials: "same-origin", cache: "no-store" });
    if (res.type === "opaqueredirect" || res.status === 401 || (res.status >= 300 && res.status < 400)) {
      return { kind: "signin", message: SESSION_EXPIRED_MESSAGE };
    }
  } catch {
    // Not reachable at all: fall through to the retry message.
  }
  return { kind: "unavailable", message: "Could not reach the server. Nothing was saved; try again in a moment." };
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
            current={{ [field.column]: field.kind === "boolean" ? initial === true : initial }}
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
