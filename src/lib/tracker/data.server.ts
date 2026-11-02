import "server-only";

import { cookies } from "next/headers";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { viewerIsAdmin } from "@/lib/access.server";
import { fixtureMode, getViewer, type Unavailable } from "@/lib/meetings/data.server";
import type { LoadedTracker } from "./tracker";

/**
 * Reads and saves the company tracker as the signed-in person, through the role-checked functions
 * public.l10_tracker_load / l10_tracker_save / l10_tracker_history_list / l10_tracker_history_get
 * (migration 20261127120000, a DRAFT until it is applied). The database decides: anyone who can open the
 * Leadership meeting (or a hub admin) reads; only a hub admin saves. No service key is used.
 *
 * Fixture mode (synthetic, never production): an in-memory tracker with "Example measurable" rows. The
 * fixture-viewer cookie "manager" or "restricted" cannot read it; everyone else is an admin there (as viewerIsAdmin).
 */

type FixtureTracker = { current: (LoadedTracker & { savedBy: string | null }) | null; history: (LoadedTracker & { savedBy: string | null })[] };
const g = globalThis as unknown as { __trackerFixture?: FixtureTracker };

const FIXTURE_DOC = {
  rockStandardPct: 80,
  measurables: [
    { id: "fx-a", name: "Example measurable A", unit: "currency", kind: "ytd", higherIsBetter: true, baselineYear: 2025, baseline: 1000, year: 2026, annualTarget: 1200, longTargetYear: 2028, longTarget: 2000, footnote: "Synthetic example row.", actuals: { Q1: { value: 280, asOf: "2026-03-31" }, Q2: { value: 560, asOf: "2026-06-30" }, Q3: { value: 820, asOf: "2026-09-30" } } },
    { id: "fx-b", name: "Example measurable B", unit: "number", kind: "level", higherIsBetter: true, baselineYear: 2025, baseline: 10, year: 2026, annualTarget: 20, longTargetYear: 2028, longTarget: 40, footnote: "", actuals: { Q1: { value: 11, asOf: "2026-03-31" }, Q2: { value: 12, asOf: "2026-06-30" }, Q3: { value: 13, asOf: "2026-09-30" } } },
  ],
  pulses: [
    { id: "fx-p1", date: "2026-07-15", scores: { trust: 3.4, conflict: 2.9, commitment: 3.6, accountability: 3.1, results: 3.5 }, behaviors: [], facilitatorNotes: "" },
    { id: "fx-p2", date: "2026-10-15", scores: { trust: 3.8, conflict: 3.0, commitment: 3.7, accountability: 2.9, results: 3.6 }, behaviors: [{ id: "fx-b1", text: "Example behavior one", score: 2.4, owner: "Pat Example", note: "Synthetic note." }, { id: "fx-b2", text: "Example behavior two", score: 2.8, owner: "", note: "" }], facilitatorNotes: "Synthetic facilitator note." },
  ],
};

function fixture(): FixtureTracker {
  g.__trackerFixture ??= { current: { version: 1, updatedAt: "2026-10-01T15:00:00Z", doc: structuredClone(FIXTURE_DOC), savedBy: "Pat Example" }, history: [] };
  return g.__trackerFixture;
}

async function fixtureViewer(): Promise<string | undefined> {
  return (await cookies()).get("fixture-viewer")?.value;
}

/** Whether this person may edit the tracker: hub admins (the same check as Restore). The database checks it again on every save. */
export const viewerCanEditTracker = viewerIsAdmin;

export type TrackerLoad = { ok: true; loaded: LoadedTracker } | { ok: false; reason: "forbidden" } | Unavailable;

/** Nothing saved yet comes back as version 0 with an empty document. */
export async function loadTracker(): Promise<TrackerLoad> {
  if (fixtureMode()) {
    if (["manager", "restricted"].includes((await fixtureViewer()) ?? "")) return { ok: false, reason: "forbidden" };
    const cur = fixture().current;
    return { ok: true, loaded: cur ? { version: cur.version, updatedAt: cur.updatedAt, doc: cur.doc } : { version: 0, updatedAt: null, doc: {} } };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_tracker_load");
  if (error) return error.code === "42501" ? { ok: false, reason: "forbidden" } : { ok: false, reason: "unavailable" };
  if (!data) return { ok: true, loaded: { version: 0, updatedAt: null, doc: {} } };
  const row = data as { version: number; updated_at: string | null; data: Record<string, unknown> };
  return { ok: true, loaded: { version: row.version, updatedAt: row.updated_at, doc: row.data ?? {} } };
}

export type TrackerSave =
  | { ok: true; version: number; updatedAt: string }
  | { ok: false; kind: "stale"; latest: LoadedTracker }
  | { ok: false; kind: "forbidden" | "invalid" | "unavailable"; message: string };

export async function saveTracker(expectedVersion: number, doc: Record<string, unknown>): Promise<TrackerSave> {
  if (fixtureMode()) {
    if (!(await viewerCanEditTracker())) return { ok: false, kind: "forbidden", message: "Only a Leadership Hub admin can edit the tracker." };
    const f = fixture();
    const version = f.current?.version ?? 0;
    if (version !== expectedVersion) return { ok: false, kind: "stale", latest: f.current ?? { version: 0, updatedAt: null, doc: {} } };
    if (f.current) f.history.push(f.current);
    const updatedAt = new Date().toISOString();
    f.current = { version: version + 1, updatedAt, doc: structuredClone(doc), savedBy: (await getViewer()).name };
    return { ok: true, version: version + 1, updatedAt };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, kind: "unavailable", message: "The tracker database is not connected." };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_tracker_save", { p_expected_version: expectedVersion, p_data: doc });
  if (!error) {
    const row = data as { version: number; updated_at: string };
    return { ok: true, version: row.version, updatedAt: row.updated_at };
  }
  if (error.code === "L1001") {
    const latest = await loadTracker();
    if (latest.ok) return { ok: false, kind: "stale", latest: latest.loaded };
    return { ok: false, kind: "unavailable", message: "Someone else saved first, and the newer version could not be loaded." };
  }
  if (error.code === "42501") return { ok: false, kind: "forbidden", message: "Only a Leadership Hub admin can edit the tracker." };
  if (error.code === "22023") return { ok: false, kind: "invalid", message: "The tracker could not be saved (it may be too large)." };
  return { ok: false, kind: "unavailable", message: "The save did not go through. Your changes are still on this page." };
}

export interface TrackerVersionRow {
  version: number;
  savedAt: string;
  savedByName: string | null;
  isCurrent: boolean;
}

/** Every saved version, newest first, without the documents. */
export async function listTrackerHistory(limit = 50): Promise<{ ok: true; rows: TrackerVersionRow[] } | { ok: false; reason: "forbidden" } | Unavailable> {
  if (fixtureMode()) {
    const loaded = await loadTracker();
    if (!loaded.ok) return loaded;
    const f = fixture();
    const all = [...f.history.map((h) => ({ ...h, isCurrent: false })), ...(f.current ? [{ ...f.current, isCurrent: true }] : [])];
    return { ok: true, rows: all.map((v) => ({ version: v.version, savedAt: v.updatedAt ?? "", savedByName: v.savedBy, isCurrent: v.isCurrent })).sort((a, b) => b.version - a.version).slice(0, limit) };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_tracker_history_list", { p_limit: limit });
  if (error) return error.code === "42501" ? { ok: false, reason: "forbidden" } : { ok: false, reason: "unavailable" };
  type Row = { version: number; saved_at: string; saved_by_name: string | null; is_current: boolean };
  return { ok: true, rows: ((data ?? []) as Row[]).map((r) => ({ version: r.version, savedAt: r.saved_at, savedByName: r.saved_by_name, isCurrent: r.is_current })) };
}

/** One version's document, or null when there is no such version. */
export async function getTrackerVersion(version: number): Promise<{ ok: true; doc: Record<string, unknown> | null } | { ok: false; reason: "forbidden" } | Unavailable> {
  if (fixtureMode()) {
    const loaded = await loadTracker();
    if (!loaded.ok) return loaded;
    const f = fixture();
    const hit = [...f.history, ...(f.current ? [f.current] : [])].find((v) => v.version === version);
    return { ok: true, doc: hit ? hit.doc : null };
  }
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const { data, error } = await supabase.rpc("l10_tracker_history_get", { p_version: version });
  if (error) return error.code === "42501" ? { ok: false, reason: "forbidden" } : { ok: false, reason: "unavailable" };
  return { ok: true, doc: data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null };
}
