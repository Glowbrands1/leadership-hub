import type { CSSProperties, ReactNode } from "react";
import { levelOf, statusKind } from "@/lib/salon/calc";
import { STATUS_LABEL } from "@/lib/salon/discrepancies";
import type { Discrepancy, EquipmentModel, Room } from "@/lib/salon/types";

export const cssVar = (name: string, value: string | number) => ({ [name]: value }) as CSSProperties;
export const ink3: CSSProperties = { color: "var(--ink-3)" };

/** Level chip, e.g. "Level 4 · Instant". */
export function LevelChip({ level, withTag = true, style }: { level: string; withTag?: boolean; style?: CSSProperties }) {
  const L = levelOf(level);
  return (
    <span className="chip" style={{ ...cssVar("--c", L.color), ...style }}>
      <i></i>
      {L.name}
      {withTag && L.tag ? ` · ${L.tag}` : ""}
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  return <span className={`status ${statusKind(status)}`}>{status}</span>;
}

export function LampTable({ m }: { m: EquipmentModel }) {
  if (!m.lamps || !m.lamps.length) return m.lampNote ? <div className="note">{m.lampNote}</div> : null;
  return (
    <details className="lamps">
      <summary>Lamp specs{m.total ? ` · ${m.total} lamps` : ""}</summary>
      <div className="tbl-wrap">
        <table className="lamp-table">
          <thead>
            <tr>
              <th>Position</th>
              <th>Qty</th>
              <th>Watt</th>
              <th>Part #</th>
              <th>Lamp</th>
            </tr>
          </thead>
          <tbody>
            {m.lamps.map((l, i) => (
              <tr key={i}>
                <td>{l[0]}</td>
                <td>{l[1] ?? ""}</td>
                <td>{l[2]}</td>
                <td className="mono">{l[3]}</td>
                <td>{l[4]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {m.lampNote ? <div className="note">{m.lampNote}</div> : null}
    </details>
  );
}

/** Clickable table row that also works from the keyboard. */
export function RowButton({ onActivate, children, className = "clickable", style, label }: { onActivate: () => void; children: ReactNode; className?: string; style?: CSSProperties; label?: string }) {
  return (
    <tr
      className={className}
      style={style}
      tabIndex={0}
      aria-label={label}
      onClick={onActivate}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onActivate();
        }
      }}
    >
      {children}
    </tr>
  );
}

/* ---------- Hub additions: discrepancy flags (marked so parity tests can set them aside) ---------- */

const SEVERITY: Discrepancy["status"][] = ["disputed", "pending", "unconfirmed", "stale"];
export const worstStatus = (items: Discrepancy[]) => SEVERITY.find((s) => items.some((d) => d.status === s));

/** Small badge naming the most serious status among the given discrepancies. */
export function PendBadge({ items, style }: { items: Discrepancy[]; style?: CSSProperties }) {
  const worst = worstStatus(items);
  if (!worst) return null;
  return (
    <span className={`pend ${worst}`} data-hub-addition="" style={style} title={items.map((d) => `${d.id}: ${d.title}`).join("\n")}>
      {STATUS_LABEL[worst]} · {items.map((d) => d.id).join(", ")}
    </span>
  );
}

function summarizeEquipment(room: Omit<Room, "baseline">, models: Record<string, EquipmentModel>) {
  const es = room.equip ?? [];
  if (!es.length) return room.level === "empty" ? "Empty" : "No equipment listed";
  return es.map((e) => `${models[e.model]?.name ?? e.model} · SN ${e.sn || "not on sheet"}`).join("; ");
}

/** Full discrepancy card: what the source says, what the newer page says, and how it is being handled. */
export function PendBox({ d, room, models, actions }: { d: Discrepancy; room?: Room; models?: Record<string, EquipmentModel>; actions?: ReactNode }) {
  const showBaseline = room?.baseline && models && JSON.stringify(room.baseline.equip ?? []) !== JSON.stringify(room.equip ?? []);
  return (
    <div className={`pend-box ${d.status}`} data-hub-addition="">
      <span className={`pend ${d.status}`}>
        {STATUS_LABEL[d.status]} · {d.id}
      </span>
      <div className="t">{d.title}</div>
      <dl>
        <dt>Source value</dt>
        <dd>{d.original}</dd>
        <dt>Newer value</dt>
        <dd>{d.newer}</dd>
        {showBaseline ? (
          <>
            <dt>Source record</dt>
            <dd>{summarizeEquipment(room!.baseline!, models!)}</dd>
            <dt>Shown here</dt>
            <dd>{summarizeEquipment(room!, models!)}</dd>
          </>
        ) : null}
        <dt>Evidence</dt>
        <dd>{d.evidence}</dd>
        <dt>Handling</dt>
        <dd>{d.handling}</dd>
        <dt>Confirm with</dt>
        <dd>{d.confirmWith}</dd>
      </dl>
      {actions}
    </div>
  );
}
