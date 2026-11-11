import { defaultQuarter, type TrackerV2 } from "@/lib/tracker/v2";

/** Every quarter id the tracker knows (its quarters, the rocks' quarters and the default), newest first. */
export function quarterIds(doc: TrackerV2, today: string): string[] {
  const ids = new Set([...doc.quarters.map((q) => q.id), ...doc.rocks.map((r) => r.quarter).filter((q) => /^\d{4}-Q[1-4]$/.test(q)), defaultQuarter(doc, today)]);
  return [...ids].sort((a, b) => b.localeCompare(a));
}

export const quarterLabel = (doc: TrackerV2, id: string) => doc.quarters.find((q) => q.id === id)?.label || `Q${id.slice(6)} ${id.slice(0, 4)}`;
