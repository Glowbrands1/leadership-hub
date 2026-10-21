import type { Measurable } from "@/lib/types";

export function formatMeasurable(unit: Measurable["unit"], value: number): string {
  switch (unit) {
    case "currency":
      if (value < 1000) return `$${value}`;
      return `$${Number.isInteger(value / 1000) ? value / 1000 : (value / 1000).toFixed(1)}K`;
    case "percent":
      return `${value.toFixed(1)}%`;
    default:
      return String(value);
  }
}

export function formatGoal(m: Measurable): string {
  return `${m.direction === "atLeast" ? "≥" : "≤"} ${formatMeasurable(m.unit, m.goal)}`;
}

/** "Rachel Stone" -> "Rachel S." to keep scorecard rows on one line. */
export function shortName(name: string): string {
  const [first, ...rest] = name.split(" ");
  return rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first;
}

/** Parse what someone types into a scorecard cell ("$172.5K", "26%", "131"). */
export function parseMeasurableInput(unit: Measurable["unit"], raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,%\s]/g, "");
  if (!cleaned) return null;
  const multiplier = /k$/i.test(cleaned) ? 1000 : 1;
  const n = Number(cleaned.replace(/k$/i, ""));
  if (!Number.isFinite(n)) return null;
  const value = n * multiplier;
  return unit === "percent" ? Math.round(value * 10) / 10 : Math.round(value);
}
