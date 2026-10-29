"use client";

import { useState, useTransition } from "react";
import { HVAC_FIELDS, parseHvacInput, validateHvacChanges, type EditError, type HvacFieldDef } from "@/lib/salon/edit";
import type { HvacUnit, RowMeta } from "@/lib/salon/types";
import { updateHvacUnit } from "./actions";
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
      {editMode ? <span className="ed-hint">Use the pencil beside a value. Age and status are worked out automatically.</span> : null}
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

const initialDraft = (f: HvacFieldDef, u: HvacUnit): string | boolean => {
  const v = u[f.key];
  return f.kind === "boolean" ? v === true : v === "" || v == null ? "" : String(v);
};

const show = (f: HvacFieldDef, u: HvacUnit) => {
  const v = u[f.key];
  if (f.kind === "boolean") return v ? "Yes" : "No";
  return v === "" || v == null ? "—" : String(v);
};

/** One field: its value, a pencil, and while open an input with Save and Cancel. */
function HvacField({ id, unit, meta, field }: { id: string; unit: HvacUnit; meta: RowMeta; field: HvacFieldDef }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | boolean>("");
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  const tid = `hvac-${id}-${field.key}`;

  const begin = () => {
    setDraft(initialDraft(field, unit));
    setError(null);
    setOpen(true);
  };
  const cancel = () => {
    setOpen(false);
    setError(null);
  };
  const save = () => {
    const changes = { [field.column]: parseHvacInput(field, draft) };
    const invalid = validateHvacChanges(changes);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    start(async () => {
      let result;
      try {
        result = await updateHvacUnit({ id, expectedVersion: meta.version, changes });
      } catch {
        setError({ kind: "unavailable", message: "Could not reach the server. Nothing was saved; try again in a moment." });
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
            save();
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
          <span className="ed-value">{show(field, unit)}</span>
          <button type="button" className="ed-pencil" data-testid={`${tid}-edit`} aria-label={`Edit ${field.label}`} onClick={begin}>
            ✎
          </button>
        </>
      )}
      {error ? (
        <div className="ed-error" role="alert" data-testid="edit-error" data-kind={error.kind}>
          <span data-testid={error.kind === "conflict" ? "conflict-message" : undefined}>{error.message}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Every editable field of one unit, shown while Edit is on. */
export function HvacEditor({ id, unit, meta }: { id: string; unit: HvacUnit; meta: RowMeta }) {
  return (
    <div className="ed-fields" data-testid={`hvac-${id}-editor`}>
      {HVAC_FIELDS.map((f) => (
        <HvacField key={f.key} id={id} unit={unit} meta={meta} field={f} />
      ))}
    </div>
  );
}
