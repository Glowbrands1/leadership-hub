/**
 * Who has been taken off which meeting (l10.attendee_removals, 20270108120000). MEMBERS stays the full list in code; a
 * removal is kept in the database and left out here, so one person can be taken off, or put back, without a release.
 */
export type Removals = Record<string, string[]>;

/** The database's rows; malformed ones are dropped. */
export function removalsFrom(rows: unknown): Removals {
  const out: Removals = {};
  if (!Array.isArray(rows)) return out;
  for (const r of rows as { meeting_key?: unknown; name?: unknown }[]) {
    if (typeof r?.meeting_key === "string" && typeof r.name === "string") (out[r.meeting_key] ??= []).push(r.name);
  }
  return out;
}

/** Full names, without the removed ones. */
export const withoutRemoved = (names: string[], removed: readonly string[] = []): string[] => names.filter((n) => !removed.includes(n));
