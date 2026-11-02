import { classifyStored, computeGaps, STALE_YEAR } from "./gaps";
import type { SalonDataset, Salon } from "./types";

export interface GapCtx {
  /** Settings the rules read (stale_year). */
  settings?: { stale_year?: string; computed_gaps?: "on" | "off" };
  /** Typed notes by salon code. */
  notes?: Record<string, { id: string; text: string }[]>;
  /** Stored findings marked resolved, by salon code. */
  resolved?: Record<string, { id: string; gap: string; note: string; by: string | null; at: string | null }[]>;
  /** Resolution notes of discrepancy-register items, by item id. */
  discrepancies?: Record<string, { note: string; by: string | null; at: string | null }>;
}

export type GapKind = "computed" | "import" | "note" | "typed";

export interface GapItem {
  text: string;
  kind: GapKind;
  /** For a typed note: its row id. */
  noteId?: string;
}

/**
 * The live gap list of one salon, with where each item comes from:
 *  - computed from the data as it is now (a gap goes away as soon as its cause is fixed);
 *  - stored import findings nobody can recompute, until someone marks them resolved with a note;
 *  - Marissa's hand-written notes (stored text matching no rule), same treatment;
 *  - notes typed in the Hub.
 * Order follows the rules; hand-written and typed notes sit where the build put them, import findings come last.
 */
export function gapItems(salon: Salon, models: SalonDataset["MODELS"], ctx: GapCtx): GapItem[] {
  const resolved = new Set((ctx.resolved?.[salon.code] ?? []).map((r) => r.gap));
  if (ctx.settings?.computed_gaps !== "on") {
    // Rule-based gaps off (the default): exactly the published page's list, in its order, minus the resolved ones, then typed notes.
    const kept = salon.gaps.filter((g) => !resolved.has(g)).map((text): GapItem => ({ text, kind: "import" }));
    return [...kept, ...(ctx.notes?.[salon.code] ?? []).map((n): GapItem => ({ text: n.text, kind: "typed", noteId: n.id }))];
  }
  const stored = salon.gaps.filter((g) => !resolved.has(g)).map((g) => ({ g, kind: classifyStored(g) }));
  const handWritten = stored.filter((s) => s.kind === "note").map((s) => s.g);
  const typed = ctx.notes?.[salon.code] ?? [];
  const texts = computeGaps(salon, models, [...handWritten, ...typed.map((n) => n.text)], ctx.settings?.stale_year ?? STALE_YEAR);
  const pool = [...handWritten.map((text) => ({ text, kind: "note" as const })), ...typed.map((n) => ({ text: n.text, kind: "typed" as const, noteId: n.id }))];
  const items: GapItem[] = texts.map((text) => {
    const at = pool.findIndex((p) => p.text === text);
    if (at >= 0) return pool.splice(at, 1)[0];
    return { text, kind: "computed" as const };
  });
  for (const s of stored) if (s.kind === "import") items.push({ text: s.g, kind: "import" });
  return items;
}

/**
 * The dataset with every salon's gaps replaced by the live list (only where the database supplied the context),
 * plus where each item comes from. Without the context (sample, file or encrypted sources) nothing changes.
 */
export function liveGaps(data: SalonDataset): { data: SalonDataset; items: Record<string, GapItem[]> | null } {
  const ctx = data.gapctx;
  if (!ctx) return { data, items: null };
  const items = Object.fromEntries(Object.entries(data.SALONS).map(([code, s]) => [code, gapItems(s, data.MODELS, ctx)]));
  const SALONS = Object.fromEntries(Object.entries(data.SALONS).map(([code, s]) => [code, { ...s, gaps: items[code].map((g) => g.text) }]));
  return { data: { ...data, SALONS }, items };
}

export const withLiveGaps = (data: SalonDataset): SalonDataset => liveGaps(data).data;
