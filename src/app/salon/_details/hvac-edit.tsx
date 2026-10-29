"use client";

import { useEffect, useState, useTransition } from "react";
import { HVAC_FIELDS, parseInput, validateHvacAdd, validateHvacChanges, type EditError, type FieldDef, type RemovedRecord } from "@/lib/salon/edit";
import type { HvacUnit, RowMeta } from "@/lib/salon/types";
import { addHvacUnit, getRemovedRecords, removeHvacUnit, restoreRecord, updateHvacUnit } from "./actions";
import { EditableField } from "./edit-ui";
import { HistoryPanel } from "./history-ui";

const initialOf = (f: FieldDef, u: HvacUnit): string | boolean => {
  const v = u[f.key as keyof HvacUnit];
  return f.kind === "boolean" ? v === true : v === "" || v == null ? "" : String(v);
};

const shownOf = (f: FieldDef, u: HvacUnit) => {
  const v = u[f.key as keyof HvacUnit];
  if (f.kind === "boolean") return v ? "Yes" : "No";
  return v === "" || v == null ? "—" : String(v);
};

const LABELS = Object.fromEntries(HVAC_FIELDS.map((f) => [f.column, f.label]));
const UNREACHABLE: EditError = { kind: "unavailable", message: "Could not reach the server. Nothing was changed; try again in a moment." };

function ErrorLine({ error }: { error: EditError | null }) {
  if (!error) return null;
  return (
    <div className="ed-error" role="alert" data-testid="edit-error" data-kind={error.kind} style={{ marginLeft: 0 }}>
      <span data-testid={error.kind === "conflict" ? "conflict-message" : undefined}>{error.message}</span>
    </div>
  );
}

/** Every editable field of one unit, plus its whole history and Remove, shown while Edit is on. */
export function HvacEditor({ id, unit, meta }: { id: string; unit: HvacUnit; meta: RowMeta }) {
  const [history, setHistory] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  const current = Object.fromEntries(HVAC_FIELDS.map((f) => [f.column, initialOf(f, unit)]));

  const remove = () =>
    start(async () => {
      try {
        const r = await removeHvacUnit({ id, expectedVersion: meta.version });
        if (!r.ok) setError(r.error);
        else setConfirming(false);
      } catch {
        setError(UNREACHABLE);
      }
    });

  return (
    <div className="ed-fields" data-testid={`hvac-${id}-editor`}>
      <div className="ed-toolbar">
        <button type="button" className="ed-cancel" data-testid={`hvac-${id}-history`} aria-expanded={history} onClick={() => setHistory((v) => !v)}>
          History
        </button>
        {confirming ? (
          <>
            <span className="ed-hint">Remove this unit? It stays in history and can be brought back.</span>
            <button type="button" className="ed-save" data-testid={`hvac-${id}-remove-confirm`} disabled={pending} onClick={remove}>
              {pending ? "Removing…" : "Yes, remove"}
            </button>
            <button type="button" className="ed-cancel" data-testid={`hvac-${id}-remove-cancel`} disabled={pending} onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" className="ed-cancel" data-testid={`hvac-${id}-remove`} onClick={() => { setError(null); setConfirming(true); }}>
            Remove unit
          </button>
        )}
      </div>
      <ErrorLine error={error} />
      {history ? <HistoryPanel table="hvac_units" rowId={id} version={meta.version} labels={LABELS} current={current} onClose={() => setHistory(false)} /> : null}
      {HVAC_FIELDS.map((f) => (
        <EditableField
          key={f.key}
          testPrefix={`hvac-${id}`}
          field={f}
          initial={initialOf(f, unit)}
          shown={shownOf(f, unit)}
          version={meta.version}
          validate={validateHvacChanges}
          save={(expectedVersion, changes) => updateHvacUnit({ id, expectedVersion, changes })}
          history={{ table: "hvac_units", rowId: id }}
        />
      ))}
    </div>
  );
}

const ADD_FIELDS = HVAC_FIELDS.filter((f) => ["tag", "pos", "make", "model", "tons", "type", "duct", "fuel", "where", "sn", "mfg", "installed"].includes(f.key));

/** Adds a unit to this salon (a tag is required). */
export function AddHvacUnit({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();

  const submit = () => {
    const values: Record<string, unknown> = {};
    for (const f of ADD_FIELDS) {
      const raw = (draft[f.key] ?? "").trim();
      if (raw !== "" || f.key === "tag") values[f.column] = parseInput(f, raw);
    }
    const invalid = validateHvacAdd(values);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    start(async () => {
      try {
        const r = await addHvacUnit({ code, values });
        if (r.ok) {
          setOpen(false);
          setDraft({});
        } else setError(r.error);
      } catch {
        setError(UNREACHABLE);
      }
    });
  };

  if (!open) {
    return (
      <div className="ed-bar" data-hub-addition="">
        <button type="button" className="ed-toggle" data-testid="hvac-add-open" onClick={() => setOpen(true)}>
          Add a unit
        </button>
      </div>
    );
  }
  return (
    <form
      className="card ed-add"
      data-hub-addition=""
      data-testid="hvac-add-form"
      style={{ marginBottom: 18 }}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h3>Add a unit</h3>
      <div className="ed-fields" style={{ borderTop: 0, paddingTop: 0, marginTop: 0 }}>
        {ADD_FIELDS.map((f) => (
          <label key={f.key} className="ed-field">
            <span className="ed-label">{f.label}{f.key === "tag" ? " *" : ""}</span>
            <input
              type="text"
              data-testid={`hvac-add-${f.key}-input`}
              value={draft[f.key] ?? ""}
              placeholder={f.hint}
              onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
              disabled={pending}
            />
          </label>
        ))}
      </div>
      <ErrorLine error={error} />
      <div className="ed-toolbar">
        <button type="submit" className="ed-save" data-testid="hvac-add-save" disabled={pending}>
          {pending ? "Adding…" : "Add unit"}
        </button>
        <button type="button" className="ed-cancel" data-testid="hvac-add-cancel" disabled={pending} onClick={() => { setOpen(false); setError(null); }}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Units that were removed and can be brought back with the same details. */
export function RemovedUnits({ code, count }: { code: string; count: number }) {
  const [list, setList] = useState<RemovedRecord[] | null>(null);
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();

  const [tick, setTick] = useState(0);

  useEffect(() => {
    // Reloads when the salon changes, a unit comes or goes (count changes after the page refreshes) or a restore is done.
    let live = true;
    getRemovedRecords({ table: "hvac_units", code }).then(
      (r) => {
        if (!live) return;
        if (r.ok) setList(r.data);
        else setError(r.error);
      },
      () => live && setError(UNREACHABLE),
    );
    return () => {
      live = false;
    };
  }, [code, count, tick]);

  if (!list?.length && !error) return null;
  return (
    <div className="card" data-hub-addition="" data-testid="hvac-removed-list" style={{ marginBottom: 18 }}>
      <h3>Removed units</h3>
      <ul className="ed-history-list">
        {(list ?? []).map((r) => (
          <li key={r.audit_id} data-testid="hvac-removed-entry" data-audit-id={r.audit_id}>
            <span className="ed-value">{r.label || "Unit"}</span>
            <button
              type="button"
              className="ed-save"
              data-testid="restore-record"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  try {
                    const res = await restoreRecord({ table: "hvac_units", auditId: r.audit_id });
                    if (!res.ok) setError(res.error);
                    else {
                      setError(null);
                      setTick((n) => n + 1);
                    }
                  } catch {
                    setError(UNREACHABLE);
                  }
                })
              }
            >
              Restore this record
            </button>
          </li>
        ))}
      </ul>
      <ErrorLine error={error} />
    </div>
  );
}
