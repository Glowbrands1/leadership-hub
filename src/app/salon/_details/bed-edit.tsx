"use client";

import { useEffect, useState, useTransition } from "react";
import { BED_FIELDS, bedRoomProblem, parseInput, validateBedAdd, validateBedChanges, type EditError, type FieldDef, type RemovedRecord } from "@/lib/salon/edit";
import type { Equipment, EquipmentModel, Room, RowMeta, Salon } from "@/lib/salon/types";
import { addBed, getRemovedRecords, removeBed, restoreRecord, updateBed } from "./actions";
import { EditableField } from "./edit-ui";
import { explainFailure } from "./explain-failure";
import { HistoryPanel } from "./history-ui";

const LABELS = Object.fromEntries(BED_FIELDS.map((f) => [f.column, f.label]));

const initialOf = (f: FieldDef, e: Equipment): string => {
  const v = e[f.key as keyof Equipment];
  return Array.isArray(v) ? v.join("\n") : v == null ? "" : String(v);
};
const shownOf = (f: FieldDef, e: Equipment, models: Record<string, EquipmentModel>) => {
  const v = e[f.key as keyof Equipment];
  if (f.key === "model") return models[e.model]?.name ?? (e.model || "—");
  if (Array.isArray(v)) return v.length ? v.join(" · ") : "—";
  return v == null || v === "" ? "—" : String(v);
};

function ErrorLine({ error }: { error: EditError | null }) {
  if (!error) return null;
  return (
    <div className="ed-error" role="alert" data-testid="edit-error" data-kind={error.kind} style={{ marginLeft: 0 }}>
      <span data-testid={error.kind === "conflict" ? "conflict-message" : undefined}>{error.message}</span>
    </div>
  );
}

const modelOptions = (models: Record<string, EquipmentModel>) => Object.entries(models).map(([value, m]) => ({ value, label: m.name }));

/** Every editable field of one bed, plus its history and Remove, shown while Edit is on. */
export function BedEditor({ id, bed, meta, models }: { id: string; bed: Equipment; meta: RowMeta; models: Record<string, EquipmentModel> }) {
  const [history, setHistory] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  const current = Object.fromEntries(BED_FIELDS.map((f) => [f.column, f.kind === "lines" ? (bed.notes ?? []) : initialOf(f, bed)]));

  const remove = () =>
    start(async () => {
      try {
        const r = await removeBed({ id, expectedVersion: meta.version });
        if (!r.ok) setError(r.error);
        else setConfirming(false);
      } catch {
        setError(await explainFailure());
      }
    });

  return (
    <div className="ed-fields" data-testid={`bed-${id}-editor`}>
      <div className="ed-toolbar">
        <button type="button" className="ed-cancel" data-testid={`bed-${id}-history`} aria-expanded={history} onClick={() => setHistory((v) => !v)}>
          History
        </button>
        {confirming ? (
          <>
            <span className="ed-hint">Remove this bed? It stays in history and can be brought back.</span>
            <button type="button" className="ed-save" data-testid={`bed-${id}-remove-confirm`} disabled={pending} onClick={remove}>
              {pending ? "Removing…" : "Yes, remove"}
            </button>
            <button type="button" className="ed-cancel" data-testid={`bed-${id}-remove-cancel`} disabled={pending} onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        ) : (
          <button
            type="button"
            className="ed-cancel"
            data-testid={`bed-${id}-remove`}
            onClick={() => {
              setError(null);
              setConfirming(true);
            }}
          >
            Remove bed
          </button>
        )}
      </div>
      <ErrorLine error={error} />
      {history ? <HistoryPanel table="room_equipment" rowId={id} version={meta.version} labels={LABELS} current={current} onClose={() => setHistory(false)} /> : null}
      {BED_FIELDS.map((f) => (
        <EditableField
          key={f.key}
          testPrefix={`bed-${id}`}
          field={f}
          initial={initialOf(f, bed)}
          shown={shownOf(f, bed, models)}
          version={meta.version}
          validate={validateBedChanges}
          save={(expectedVersion, changes) => updateBed({ id, expectedVersion, changes })}
          history={{ table: "room_equipment", rowId: id }}
          options={f.kind === "select" ? modelOptions(models) : undefined}
        />
      ))}
    </div>
  );
}

/** Adds a bed to one room. */
function AddBed({ roomId, models }: { roomId: string; models: Record<string, EquipmentModel> }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<EditError | null>(null);
  const [pending, start] = useTransition();
  const tid = `room-${roomId}-add`;

  const submit = () => {
    const values: Record<string, unknown> = {};
    for (const f of BED_FIELDS) {
      const raw = (draft[f.key] ?? "").trim();
      if (raw !== "" || f.key === "model") values[f.column] = parseInput(f, raw);
    }
    const invalid = validateBedAdd(values);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    start(async () => {
      try {
        const r = await addBed({ roomId, values });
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
        Add a bed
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
        {BED_FIELDS.map((f) => (
          <label key={f.key} className="ed-field">
            <span className="ed-label">
              {f.label}
              {f.key === "model" ? " *" : ""}
            </span>
            {f.kind === "select" ? (
              <select data-testid={`${tid}-${f.key}-input`} value={draft[f.key] ?? ""} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} disabled={pending}>
                <option value="">Choose a model…</option>
                {modelOptions(models).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : f.kind === "lines" ? (
              <textarea data-testid={`${tid}-${f.key}-input`} rows={2} value={draft[f.key] ?? ""} placeholder={f.hint} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} disabled={pending} />
            ) : (
              <input type="text" data-testid={`${tid}-${f.key}-input`} value={draft[f.key] ?? ""} placeholder={f.hint} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} disabled={pending} />
            )}
          </label>
        ))}
      </div>
      <ErrorLine error={error} />
      <div className="ed-toolbar">
        <button type="submit" className="ed-save" data-testid={`${tid}-save`} disabled={pending}>
          {pending ? "Adding…" : "Add bed"}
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

/**
 * Edit-mode tools for the salon's rooms: add a bed to any numbered room, and bring back
 * beds that were removed. Works for rooms with no bed at all.
 */
export function BedTools({ s, roomIds, models, bedCount }: { s: Salon; roomIds: string[] | undefined; models: Record<string, EquipmentModel>; bedCount: number }) {
  const [list, setList] = useState<RemovedRecord[] | null>(null);
  const [error, setError] = useState<EditError | null>(null);
  const [tick, setTick] = useState(0);
  const [pending, start] = useTransition();

  useEffect(() => {
    // Reloads when the salon changes, a bed comes or goes (the count changes after the page refreshes) or a restore is done.
    let live = true;
    getRemovedRecords({ table: "room_equipment", code: s.code }).then(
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
  }, [s.code, bedCount, tick]);

  if (!roomIds || roomIds.length !== s.rooms.length) return null;
  const rooms = s.rooms.map((r: Room, i) => ({ r, rowId: roomIds[i] })).filter((x) => x.r.id);
  return (
    <div className="card" data-hub-addition="" data-testid="bed-tools" style={{ marginTop: 18 }}>
      <h3>Add or bring back beds</h3>
      <ul className="ed-history-list">
        {rooms.map(({ r, rowId }) => {
          const gone = (list ?? []).filter((x) => x.room_row_id === rowId);
          return (
            <li key={rowId} data-testid={`room-${rowId}-tools`}>
              <div className="ed-toolbar">
                <b>Rm {r.id}</b>
                <span className="ed-hint">
                  {(r.equip ?? []).length} bed{(r.equip ?? []).length === 1 ? "" : "s"}
                </span>
                {bedRoomProblem(r.id, r.level) ? (
                  <span className="ed-hint" data-testid={`room-${rowId}-add-blocked`}>
                    {bedRoomProblem(r.id, r.level)}
                  </span>
                ) : (
                  <AddBed roomId={rowId} models={models} />
                )}
              </div>
              {gone.map((x) => (
                <div key={x.audit_id} className="ed-history-change" data-testid="bed-removed-entry" data-audit-id={x.audit_id}>
                  <span className="ed-value">Removed: {x.label || "bed"}</span>
                  <button
                    type="button"
                    className="ed-save"
                    data-testid="restore-record"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        try {
                          const res = await restoreRecord({ table: "room_equipment", auditId: x.audit_id });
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
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      <ErrorLine error={error} />
    </div>
  );
}
