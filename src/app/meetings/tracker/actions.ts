"use server";

import { getTrackerVersion, saveTracker, viewerCanEditTracker, type TrackerSave } from "@/lib/tracker/data.server";
import { readTracker } from "@/lib/tracker/tracker";

/**
 * Saves the tracker as the signed-in person. Server Functions can be called directly, so the shape is checked
 * here, only hub admins get through, and the database re-checks the role on every save.
 */
export async function saveTrackerAction(expectedVersion: number, doc: Record<string, unknown>): Promise<TrackerSave> {
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) return { ok: false, kind: "invalid", message: "Invalid version." };
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { ok: false, kind: "invalid", message: "Invalid tracker data." };
  if (!(await viewerCanEditTracker())) return { ok: false, kind: "forbidden", message: "Only a Leadership Hub admin can edit the tracker." };
  // Stored in its cleaned form: unknown fields are kept, bad values dropped.
  return saveTracker(expectedVersion, readTracker(doc) as unknown as Record<string, unknown>);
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
