import { readTrackerV2, type TrackerV2 } from "./v2";

/**
 * Reads a JB & Associates Quarterly Tracker export (the app's JSON) into the Hub's tracker document. Read in the
 * browser only; nothing is sent anywhere until an admin confirms, and then it is one normal versioned save.
 * Tolerant: anything malformed is dropped and listed as a warning, never thrown.
 */

export interface ImportPreview {
  doc: TrackerV2;
  counts: { label: string; count: number }[];
  warnings: string[];
  /** The export's business-plan part (plan.core), kept aside: it goes to the Business Plan in a separate step. */
  core: Record<string, unknown> | null;
}

const KNOWN = ["quarters", "rocks", "goals", "years", "teamhealth", "issues", "settings", "plan"];

export function parseExport(raw: unknown): ImportPreview | { error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "This file is not a Quarterly Tracker export (it is not a JSON object)." };
  const o = raw as Record<string, unknown>;
  if (!KNOWN.some((k) => k in o)) return { error: "This file is not a Quarterly Tracker export (none of its parts were found)." };
  const doc = readTrackerV2(o);
  const plan = (o.plan && typeof o.plan === "object" ? o.plan : {}) as Record<string, unknown>;
  const ref = (plan.reference && typeof plan.reference === "object" ? plan.reference : {}) as Record<string, unknown>;
  const ty = (plan.threeyear && typeof plan.threeyear === "object" ? plan.threeyear : {}) as Record<string, unknown>;
  const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  const warnings: string[] = [];
  const check = (label: string, raw: unknown, kept: number) => {
    const dropped = len(raw) - kept;
    if (dropped > 0) warnings.push(`${dropped} of ${len(raw)} ${label} could not be read and will be left out.`);
  };
  const yearMeasurables = doc.years.reduce((s, y) => s + y.measurables.length, 0);
  const behaviors = doc.teamhealth.reduce((s, p) => s + p.behaviors.length, 0);
  check("quarters", o.quarters, doc.quarters.length);
  check("rocks", o.rocks, doc.rocks.length);
  check("annual goals", o.goals, doc.goals.length);
  check("years", o.years, doc.years.length);
  check("Team Health pulses", o.teamhealth, doc.teamhealth.length);
  check("long-term issues", o.issues, doc.issues.length);
  check("3-year measurables", ty.measurables, doc.plan.threeyear.measurables.length);
  check("“What does it look like?” items", ty.looksLike, doc.plan.threeyear.looksLike.length);
  check("flywheels", ref.flywheels, doc.plan.reference.flywheels.length);
  check("key people", ref.people, doc.plan.reference.people.length);
  const orphanRocks = doc.rocks.filter((r) => !doc.quarters.some((q) => q.id === r.quarter)).length;
  if (orphanRocks) warnings.push(`${orphanRocks} rocks belong to a quarter that is not in the file; they are kept and appear under their quarter id.`);
  const unknown = Object.keys(o).filter((k) => !KNOWN.includes(k));
  if (unknown.length) warnings.push(`Parts the Hub does not use were ignored: ${unknown.join(", ")}.`);
  const core = plan.core && typeof plan.core === "object" && !Array.isArray(plan.core) ? (plan.core as Record<string, unknown>) : null;
  return {
    doc,
    core,
    warnings,
    counts: [
      { label: "Quarters", count: doc.quarters.length },
      { label: "Rocks", count: doc.rocks.length },
      { label: "Annual goals", count: doc.goals.length },
      { label: "Years", count: doc.years.length },
      { label: "Annual measurables", count: yearMeasurables },
      { label: "Team Health pulses", count: doc.teamhealth.length },
      { label: "Team Health behaviours", count: behaviors },
      { label: "Long-term issues", count: doc.issues.length },
      { label: "3-year measurables", count: doc.plan.threeyear.measurables.length },
      { label: "“What does it look like?”", count: doc.plan.threeyear.looksLike.length },
      { label: "Flywheels", count: doc.plan.reference.flywheels.length },
      { label: "Key people", count: doc.plan.reference.people.length },
    ],
  };
}
