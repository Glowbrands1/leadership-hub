"use client";

import { useEffect, useState, useTransition } from "react";
import type { EditError, HistoryData, HistoryEntry } from "@/lib/salon/edit";
import { getHistory, restoreValue, revertToSource } from "./actions";
import { explainFailure } from "./explain-failure";

const text = (v: unknown): string =>
  Array.isArray(v) ? (v.length ? v.join(" · ") : "—") : v === null || v === undefined || v === "" ? "—" : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v);
const same = (a: unknown, b: unknown) =>
  Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a ?? []) === JSON.stringify(b ?? []) : (a === null || a === undefined ? "" : String(a)) === (b === null || b === undefined ? "" : String(b));

const SOURCE_LABEL: Record<HistoryEntry["source"], string> = { edit: "Edit", restore: "Restore", import: "Import" };

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
};

/**
 * What changed, newest first, with the old and new value, who and when. Editors can put
 * an old value back (a new edit, so history only grows) or return to the imported value.
 * Pass `columns` to show one field, or leave it out for the whole record.
 */
export function HistoryPanel({
  table,
  rowId,
  version,
  columns,
  labels,
  current,
  onClose,
}: {
  table: string;
  rowId: string;
  /** The row's version now; sent with a restore so a stale view is a conflict. */
  version: number;
  columns?: string[];
  labels: Record<string, string>;
  /** Each field's value now, to leave out "restore" where it would change nothing. */
  current: Record<string, unknown>;
  onClose: () => void;
}) {
  const [data, setData] = useState<HistoryData | null>(null);
  const [error, setError] = useState<EditError | null>(null);
  const [tick, setTick] = useState(0);
  const [pending, start] = useTransition();

  useEffect(() => {
    // Loads when opened and again after the row's version changes or a restore is done.
    let live = true;
    getHistory({ table, rowId }).then(
      (r) => {
        if (!live) return;
        // A message from the last action (for example a conflict) stays until the next action: only the list changes here.
        if (r.ok) setData(r.data);
        else setError(r.error);
      },
      () => {
        if (live) void explainFailure().then((e) => live && setError(e));
      },
    );
    return () => {
      live = false;
    };
  }, [table, rowId, version, tick]);

  const run = (action: () => Promise<{ ok: boolean; error?: EditError }>) => {
    setError(null);
    start(async () => {
      try {
        const r = await action();
        if (r.ok) setTick((n) => n + 1);
        else setError(r.error ?? null);
      } catch {
        setError(await explainFailure());
      }
    });
  };

  const shown = (data?.entries ?? [])
    .map((e) => ({ ...e, changes: columns ? e.changes.filter((c) => columns.includes(c.column)) : e.changes }))
    .filter((e) => e.changes.length);
  const revertable = data?.source ? (columns ?? Object.keys(data.source)).filter((c) => c in (data.source ?? {}) && !same(data.source![c], current[c])) : [];

  return (
    <div className="ed-history" data-testid="history-list" aria-label="History">
      <div className="ed-history-head">
        <b>History</b>
        <button type="button" className="ed-cancel" onClick={onClose}>
          Close
        </button>
      </div>
      {revertable.map((c) => (
        <div key={c} className="ed-history-source">
          Imported value of {labels[c] ?? c}: <b>{text(data!.source![c])}</b>{" "}
          <button type="button" className="ed-save" data-testid="revert-source" data-column={c} disabled={pending} onClick={() => run(() => revertToSource({ table, id: rowId, expectedVersion: version, column: c }))}>
            Revert to source value
          </button>
        </div>
      ))}
      {!data && !error ? <div className="ed-hint">Loading…</div> : null}
      {data && !shown.length ? <div className="ed-hint">No changes have been made here yet.</div> : null}
      <ul className="ed-history-list">
        {shown.map((e) => (
          <li key={e.id} data-testid="history-entry" data-audit-id={e.id} data-source={e.source}>
            <div className="ed-history-who">
              {e.by ?? "A teammate"} · {when(e.at)} · <span className="ed-badge">{e.action === "delete" ? "Removed" : e.action === "insert" ? "Added" : SOURCE_LABEL[e.source]}</span>
            </div>
            {e.changes.map((c) => (
              <div key={c.column} className="ed-history-change" data-testid="history-change" data-column={c.column}>
                <span className="ed-label">{labels[c.column] ?? c.column}</span>
                <span className="ed-value">
                  {text(c.before)} → {text(c.after)}
                </span>
                {e.action === "update" && !same(c.before, current[c.column]) ? (
                  <button
                    type="button"
                    className="ed-save"
                    data-testid="restore-value"
                    disabled={pending}
                    onClick={() => run(() => restoreValue({ table, id: rowId, expectedVersion: version, column: c.column, auditId: e.id }))}
                  >
                    Restore old value
                  </button>
                ) : null}
              </div>
            ))}
          </li>
        ))}
      </ul>
      {error ? (
        <div className="ed-error" role="alert" data-testid="edit-error" data-kind={error.kind} style={{ marginLeft: 0 }}>
          <span data-testid={error.kind === "conflict" ? "conflict-message" : undefined}>{error.message}</span>
          {error.kind === "conflict" ? <span data-testid="history-refreshed"> The list has been refreshed.</span> : null}
        </div>
      ) : null}
    </div>
  );
}
