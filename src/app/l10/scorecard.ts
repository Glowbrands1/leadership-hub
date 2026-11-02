import type { Measurable } from "@/lib/types";

export function formatMeasurable(unit: Measurable["unit"], value: number | null): string {
  if (value === null) return "—";
  switch (unit) {
    case "currency":
      if (Math.abs(value) >= 1000) return `$${Number.isInteger(value / 1000) ? value / 1000 : (value / 1000).toFixed(1)}K`;
      return `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
    case "percent":
      return `${value.toFixed(Math.abs(value) < 10 ? 2 : 1).replace(/\.?0+$/, "")}%`;
    default:
      return String(value);
  }
}

export function formatGoal(m: Measurable): string {
  return m.goalText ?? `${m.direction === "atLeast" ? "≥" : "≤"} ${formatMeasurable(m.unit, m.goal)}`;
}

/** "Rachel Stone" -> "Rachel S." to keep scorecard rows on one line. */
export function shortName(name: string): string {
  const [first, ...rest] = name.split(" ");
  return rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first;
}

/** "2026-07-26" -> "7/26" */
export function weekLabel(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(m)}/${Number(d)}`;
}

/** Parse what someone types into a scorecard cell ("$172.5K", "26%", "131"). Empty clears the cell. */
export function parseMeasurableInput(unit: Measurable["unit"], raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,%\s]/g, "");
  if (!cleaned) return null;
  const multiplier = /k$/i.test(cleaned) ? 1000 : 1;
  const n = Number(cleaned.replace(/k$/i, ""));
  if (!Number.isFinite(n)) return null;
  const value = n * multiplier;
  return unit === "count" ? Math.round(value) : Math.round(value * 100) / 100;
}
