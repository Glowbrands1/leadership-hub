"use client";

import { Fragment, useEffect, useState, useTransition } from "react";
import { parseInput, parseLamps, type EditError, type FieldDef, type RemovedRecord, type RowKindDef } from "@/lib/salon/edit";
import type { RowMeta } from "@/lib/salon/types";
import { addRow, getRemovedRecords, removeRow, restoreRecord, updateRow } from "./actions";
import { EditableField } from "./edit-ui";
import { explainFailure } from "./explain-failure";
import { HistoryPanel } from "./history-ui";

type Options = Record<string, { value: string; label: string }[]>;

function ErrorLine({ error }: { error: EditError | null }) {
  if (!error) return null;
  return (
    <div className="ed-error" role="alert" data-testid="edit-error" data-kind={error.kind} style={{ marginLeft: 0 }}>
      <span data-testid={error.kind === "conflict" ? "conflict-message" : undefined}>{error.message}</span>
    </div>
  );
}

/** Every editable field of one row (a fixture, door or legend item), with its history and Remove. */
export function RowEditor({
  def,
  id,
  meta,
  initialOf,
  shownOf,
  options = {},
  validate,
  onRemoved,
}: {
  def: RowKindDef;
  id: string;
  meta: RowMeta;
  /** Called once the record is removed (e.g. to close a panel that showed it). */
  onRemoved?: () => void;
  initialOf: (f: FieldDef) => string | boolean;
  shownOf: (f: FieldDef) => string;
  options?: Options;
  /** Extra checks that need to know about the row (replaces the kind's own value rules). */
  validate?: (changes: Record<string, unknown>) => EditError | null;
}) {
  const [history, setHistory] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  const prefix = `${def.kind}-${id}`;
  const labels = Object.fromEntries(def.fields.map((f) => [f.column, f.label]));
  const current = Object.fromEntries(def.fields.map((f) => [f.column, f.kind === "lamps" ? parseLamps(String(initialOf(f))) : initialOf(f)]));

  const remove = () =>
    start(async () => {
      try {
        const r = await removeRow({ kind: def.kind, id, expectedVersion: meta.version });
        if (!r.ok) setError(r.error);
        else {
          setConfirming(false);
          setGone(true);
          onRemoved?.();
        }
      } catch {
        setError(await explainFailure());
      }
    });

  if (gone) {
    // The record is gone: no stale fields to edit while the page catches up.
    return (
      <div className="ed-hint" role="status" data-testid={`${prefix}-removed`}>
        Removed. You can bring it back from the list of removed records.
      </div>
    );
  }

  return (
    <div className="ed-fields" data-testid={`${prefix}-editor`}>
      <div className="ed-toolbar">
        <button type="button" className="ed-cancel" data-testid={`${prefix}-history`} aria-expanded={history} onClick={() => setHistory((v) => !v)}>
          History
        </button>
        {confirming ? (
          <>
            <span className="ed-hint">Remove this {def.noun}? It stays in history and can be brought back.</span>
            <button type="button" className="ed-save" data-testid={`${prefix}-remove-confirm`} disabled={pending} onClick={remove}>
              {pending ? "Removing…" : "Yes, remove"}
            </button>
            <button type="button" className="ed-cancel" data-testid={`${prefix}-remove-cancel`} disabled={pending} onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        ) : def.removeRpc ? (
          <button
            type="button"
            className="ed-cancel"
            data-testid={`${prefix}-remove`}
            onClick={() => {
              setError(null);
              setConfirming(true);
            }}
          >
            Remove {def.noun}
          </button>
        ) : null}
      </div>
      <ErrorLine error={error} />
      {history ? <HistoryPanel table={def.table} rowId={id} version={meta.version} labels={labels} current={current} onClose={() => setHistory(false)} /> : null}
      {def.fields.map((f, i) => (
        <Fragment key={f.key}>
          {f.group && f.group !== def.fields[i - 1]?.group ? <h4 className="ed-group">{f.group}</h4> : null}
        <EditableField
          testPrefix={prefix}
          field={f}
          initial={initialOf(f)}
          shown={shownOf(f)}
          version={meta.version}
          validate={validate ?? def.validateChanges}
          save={(expectedVersion, changes) => updateRow({ kind: def.kind, id, expectedVersion, changes })}
          history={{ table: def.table, rowId: id }}
          options={options[f.key]}
        />
        </Fragment>
      ))}
    </div>
  );
}

/** Adds a row to the salon. `required` are the field keys that must be filled. */
export function AddRow({ def, code, required, options = {}, defaults = {} }: { def: RowKindDef; code: string; required: string[]; options?: Options; defaults?: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  const tid = `${def.kind}-add`;
  const value = (f: FieldDef) => draft[f.key] ?? (f.kind === "boolean" ? f.default === true : (defaults[f.key] ?? ""));

  const submit = () => {
    const values: Record<string, unknown> = {};
    for (const f of def.fields) {
      const raw = value(f);
      if (f.kind === "boolean") values[f.column] = raw === true;
      else if (String(raw).trim() !== "" || required.includes(f.key)) values[f.column] = parseInput(f, String(raw));
    }
    const invalid = def.validateAdd(values);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    start(async () => {
      try {
        const r = await addRow({ kind: def.kind, code, values });
        if (r.ok) {
          setOpen(false);
          setDraft({});
        } else setError(r.error);
      } catch {
        setError(await explainFailure());
      }
    });
  };

  if (!open) {
    return (
      <button type="button" className="ed-toggle" data-testid={`${tid}-open`} onClick={() => setOpen(true)}>
        Add a {def.noun}
      </button>
    );
  }
  return (
    <form
      className="card ed-add"
      data-testid={`${tid}-form`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="ed-fields" style={{ borderTop: 0, paddingTop: 0, marginTop: 0 }}>
        {def.fields.map((f) => (
          <label key={f.key} className="ed-field">
            <span className="ed-label">
              {f.label}
              {required.includes(f.key) ? " *" : ""}
            </span>
            {f.kind === "boolean" ? (
              <input type="checkbox" data-testid={`${tid}-${f.key}-input`} checked={value(f) === true} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.checked })} disabled={pending} />
            ) : f.kind === "select" ? (
              <select data-testid={`${tid}-${f.key}-input`} value={String(value(f))} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} disabled={pending}>
                <option value="">Choose…</option>
                {(options[f.key] ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : f.kind === "textarea" || f.kind === "lines" || f.kind === "lamps" ? (
              <textarea data-testid={`${tid}-${f.key}-input`} rows={2} value={String(value(f))} placeholder={f.hint} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} disabled={pending} />
            ) : (
              <input type="text" data-testid={`${tid}-${f.key}-input`} value={String(value(f))} placeholder={f.hint} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} disabled={pending} />
            )}
          </label>
        ))}
      </div>
      <ErrorLine error={error} />
      <div className="ed-toolbar">
        <button type="submit" className="ed-save" data-testid={`${tid}-save`} disabled={pending}>
          {pending ? "Adding…" : `Add ${def.noun}`}
        </button>
        <button
          type="button"
          className="ed-cancel"
          data-testid={`${tid}-cancel`}
          disabled={pending}
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Rows that were removed and can be brought back with the same details and position. */
export function RemovedRows({ def, code, count }: { def: RowKindDef; code: string; count: number }) {
  const [list, setList] = useState<RemovedRecord[] | null>(null);
  const [error, setError] = useState<EditError | null>(null);
  const [tick, setTick] = useState(0);
  const [pending, start] = useTransition();

  useEffect(() => {
    // Reloads when the salon changes, a row comes or goes (count changes after the page refreshes) or a restore is done.
    let live = true;
    getRemovedRecords({ table: def.table, code }).then(
      (r) => {
        if (!live) return;
        if (r.ok) setList(r.data);
        else setError(r.error);
      },
      () => {
        if (live) void explainFailure().then((e) => live && setError(e));
      },
    );
    return () => {
      live = false;
    };
  }, [def.table, code, count, tick]);

  if (!list?.length && !error) return null;
  return (
    <div data-testid={`${def.kind}-removed-list`}>
      <ul className="ed-history-list">
        {(list ?? []).map((x) => (
          <li key={x.audit_id} className="ed-history-change" data-testid={`${def.kind}-removed-entry`} data-audit-id={x.audit_id}>
            <span className="ed-value">Removed: {x.label || def.noun}</span>
            <button
              type="button"
              className="ed-save"
              data-testid="restore-record"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  try {
                    const res = await restoreRecord({ table: def.table, auditId: x.audit_id });
                    if (!res.ok) setError(res.error);
                    else {
                      setError(null);
                      setTick((n) => n + 1);
                    }
                  } catch {
                    setError(await explainFailure());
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
