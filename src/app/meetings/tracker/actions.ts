"use server";

import { getTrackerVersion, saveTracker, viewerCanEditTracker, type TrackerSave } from "@/lib/tracker/data.server";
import { readTrackerV2 } from "@/lib/tracker/v2";
import { coreToVto } from "@/lib/tracker/core";
import { loadMeeting, saveMeeting } from "@/lib/meetings/data.server";
import { newItemId } from "@/lib/meetings/doc";

/**
 * Saves the tracker as the signed-in person. Server Functions can be called directly, so the shape is checked
 * here, only hub admins get through, and the database re-checks the role on every save.
 */
export async function saveTrackerAction(expectedVersion: number, doc: Record<string, unknown>): Promise<TrackerSave> {
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) return { ok: false, kind: "invalid", message: "Invalid version." };
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { ok: false, kind: "invalid", message: "Invalid tracker data." };
  if (!(await viewerCanEditTracker())) return { ok: false, kind: "forbidden", message: "Only a Leadership Hub admin can edit the tracker." };
  // Stored in its cleaned form: unknown fields are kept, bad values dropped.
  return saveTracker(expectedVersion, readTrackerV2(doc) as unknown as Record<string, unknown>);
}

/** Restores an old version by saving it on top of the current one (nothing is deleted; history keeps both). */
export async function restoreTrackerAction(version: number, expectedVersion: number): Promise<TrackerSave> {
  if (!Number.isInteger(version) || version < 1) return { ok: false, kind: "invalid", message: "Unknown version." };
  if (!(await viewerCanEditTracker())) return { ok: false, kind: "forbidden", message: "Only a Leadership Hub admin can restore the tracker." };
  const old = await getTrackerVersion(version);
  if (!old.ok) return { ok: false, kind: old.reason === "forbidden" ? "forbidden" : "unavailable", message: "That version could not be loaded." };
  if (!old.doc) return { ok: false, kind: "invalid", message: "There is no such version." };
  return saveTracker(expectedVersion, old.doc);
}

export type CoreImport = { ok: true; changed: string[] } | { ok: false; message: string };

/**
 * The export's business-plan part (plan.core) into the Leadership meeting's Business Plan: ONE versioned save of the
 * Leadership document that changes only the business-plan fields present in the file (vision, mission, niche, core
 * values, marketing by brand, revised). Hub admins only; the database checks the role again. The previous version
 * stays in the Leadership L10's History. If someone saved the meeting in between, it re-reads and tries once more.
 */
export async function importBusinessPlanAction(core: unknown): Promise<CoreImport> {
  if (!(await viewerCanEditTracker())) return { ok: false, message: "Only a Leadership Hub admin can update the Business Plan from an import." };
  const { patch, summary } = coreToVto(core, newItemId);
  if (!summary.length) return { ok: false, message: "The file has no business-plan fields to import." };
  for (let attempt = 0; attempt < 2; attempt++) {
    const loaded = await loadMeeting("leadership");
    if (!loaded.ok) return { ok: false, message: "The Leadership L10 could not be loaded, so the Business Plan was not changed." };
    const doc = loaded.loaded.doc ?? {};
    const vto = doc.vto && typeof doc.vto === "object" && !Array.isArray(doc.vto) ? (doc.vto as Record<string, unknown>) : {};
    const res = await saveMeeting("leadership", loaded.loaded.version, { ...doc, vto: { ...vto, ...patch } });
    if (res.ok) return { ok: true, changed: summary };
    if (res.kind !== "stale") return { ok: false, message: res.message };
  }
  return { ok: false, message: "The Leadership L10 was being saved by someone else. Try again in a moment." };
}
