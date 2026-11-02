import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MetricFormat, ScorecardRow } from "@/hooks/use-l10-meeting";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

export interface NewMetric {
  metric: string;
  owner: string;
  goal: string;
  goalValue: number;
  format: MetricFormat;
  higherIsBetter: boolean;
}

interface Props {
  rows: ScorecardRow[];
  weekCount: number;
  weekEndings: string[];
  onAddWeek: () => void;
  onUpdateCell: (rowId: string, weekIdx: number, value: number | null) => void;
  onAddMetric: (m: NewMetric) => void;
  onRemoveMetric: (rowId: string) => void;
  people: string[];
}

function isMiss(row: ScorecardRow, val: number | null) {
  if (val == null) return false;
  if (row.bidirectional) return false;
  return row.higherIsBetter ? val < row.goalValue : val > row.goalValue;
}

function fmtValue(v: number | null, format: MetricFormat): string {
  if (v == null) return "—";
  if (format === "percent") {
    const s = v.toFixed(Math.abs(v) < 10 ? 2 : 1).replace(/\.?0+$/, "");
    return `${s}%`;
  }
  if (format === "currency") {
    if (Math.abs(v) >= 1000) return `$${v.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
    return `$${v.toFixed(2)}`;
  }
  return v.toLocaleString();
}

function EditableCell({
  value,
  format,
  onCommit,
  isMissed,
}: {
  value: number | null;
  format: MetricFormat;
  onCommit: (v: number | null) => void;
  isMissed: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value == null ? "" : String(value));

  if (editing) {
    return (
      <Input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const cleaned = draft.replace(/[$,%\s]/g, "");
          const n = cleaned === "" ? null : Number(cleaned);
          onCommit(Number.isFinite(n as number) ? (n as number) : null);
          setEditing(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(value == null ? "" : String(value));
            setEditing(false);
          }
        }}
        className="h-7 w-full min-w-[70px] px-1.5 text-right tabular-nums"
      />
    );
  }

  return (
    <button
      onClick={() => {
        setDraft(value == null ? "" : String(value));
        setEditing(true);
      }}
      className={
        "w-full rounded px-1.5 py-1 text-right tabular-nums whitespace-nowrap transition-colors hover:bg-secondary/60 " +
        (value == null
          ? "text-muted-foreground"
          : value < 0
            ? "text-negative"
            : isMissed
              ? "text-foreground"
              : "text-positive")
      }
    >
      {fmtValue(value, format)}
    </button>
  );
}


function shortDate(mmddyyyy: string): string {
  const [mm, dd] = mmddyyyy.split("/");
  if (!mm || !dd) return mmddyyyy;
  return `${Number(mm)}/${Number(dd)}`;
}

export function Scorecard({ rows, weekCount, weekEndings, onAddWeek, onUpdateCell, onAddMetric, onRemoveMetric, people }: Props) {
  const order = Array.from({ length: weekCount }, (_, i) => weekCount - 1 - i);
  const [metric, setMetric] = useState("");
  const [owner, setOwner] = useState(people[0] ?? "");
  const [goal, setGoal] = useState("");
  const [format, setFormat] = useState<MetricFormat>("percent");
  const [higher, setHigher] = useState(true);

  const submitMetric = () => {
    if (!metric.trim()) return;
    const goalValue = Number(goal.replace(/[^0-9.\-]/g, "")) || 0;
    onAddMetric({
      metric: metric.trim(),
      owner,
      goal: goal.trim() || (higher ? `≥ ${goalValue}` : `≤ ${goalValue}`),
      goalValue,
      format,
      higherIsBetter: higher,
    });
    setMetric("");
    setGoal("");
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Most recent week first. Tap any cell to edit. Off-goal cells highlight in red.
        </p>
        <Button size="sm" variant="secondary" onClick={onAddWeek}>
          <Plus className="h-3.5 w-3.5" /> Add week
        </Button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-[var(--shadow-soft)]">
        <table className="w-full text-sm">
          <thead className="bg-secondary/60 text-muted-foreground">
            <tr>
              <th className="sticky left-0 z-10 bg-secondary/60 px-4 py-3 text-left font-medium">Metric</th>
              <th className="px-3 py-3 text-left font-medium">Owner</th>
              <th className="px-3 py-3 text-left font-medium">Goal</th>
              {order.map((i) => (
                <th
                  key={i}
                  className={
                    "px-2 py-3 text-right font-medium tabular-nums " +
                    (i === weekCount - 1 ? "text-foreground" : "")
                  }
                >
                  {shortDate(weekEndings[i] ?? "")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border">
                <td className="group sticky left-0 z-10 bg-card px-4 py-2 font-medium text-foreground">
                  <span className="inline-flex items-center gap-2">
                    {r.metric}
                    <button
                      onClick={() => onRemoveMetric(r.id)}
                      title="Remove metric"
                      className="opacity-0 transition-opacity group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3 text-muted-foreground" />
                    </button>
                  </span>
                </td>
                <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{r.owner}</td>
                <td className="px-3 py-2 whitespace-nowrap tabular-nums text-muted-foreground">
                  {r.goal}
                </td>
                {order.map((i) => {
                  const v = r.weeks[i] ?? null;
                  return (
                    <td key={i} className="px-1 py-1">
                      <EditableCell
                        value={v}
                        format={r.format}
                        isMissed={isMiss(r, v)}
                        onCommit={(nv) => onUpdateCell(r.id, i, nv)}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>

      </div>

      <div className="rounded-xl border border-dashed border-border bg-secondary/30 p-3">
        <div className="mb-2 text-xs font-medium text-muted-foreground">Add metric</div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={metric}
            onChange={(e) => setMetric(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submitMetric()}
            placeholder="Metric name…"
            className="min-w-[220px] flex-1 bg-background"
          />
          <select
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            {people.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <Input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Goal e.g. 10"
            className="w-[130px] bg-background"
          />
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as MetricFormat)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="percent">%</option>
            <option value="currency">$</option>
            <option value="number">#</option>
          </select>
          <select
            value={higher ? "up" : "down"}
            onChange={(e) => setHigher(e.target.value === "up")}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="up">Higher is better</option>
            <option value="down">Lower is better</option>
          </select>
          <Button variant="secondary" onClick={submitMetric}>
            <Plus className="h-4 w-4" /> Add
          </Button>
        </div>
      </div>
    </div>
  );
}
