/**
 * Who has been taken off which meeting (l10.attendee_removals, 20270108120000). MEMBERS stays the full list in code; a
 * removal is kept in the database and left out here, so one person can be taken off, or put back, without a release.
 */
export type Removals = Record<string, string[]>;

/** Shown to someone whose only active role is this meeting (the database refuses it too, code L1001). Pau's words. */
export const ONLY_ACCESS_MESSAGE = "You can't remove yourself from this meeting because it's your only access to the Hub. Ask a Hub admin.";

/** The database's rows; malformed ones are dropped. */
export function removalsFrom(rows: unknown): Removals {
  const out: Removals = {};
  if (!Array.isArray(rows)) return out;
  for (const r of rows as { meeting_key?: unknown; name?: unknown }[]) {
    if (typeof r?.meeting_key === "string" && typeof r.name === "string") (out[r.meeting_key] ??= []).push(r.name);
  }
  return out;
}

/**
 * Who has been put on which meeting from the People page (l10.meeting_members.from_page, 20270115120000), as full names:
 * shown after the people in MEMBERS. Read and shaped exactly like the removals; someone added and then taken off is in both.
 */
export type Additions = Record<string, string[]>;
export const additionsFrom = (rows: unknown): Additions => removalsFrom(rows);

/** The list in code, then the people added from the page (each once), without the removed ones. Full names. */
export const listedNames = (inCode: string[], added: readonly string[] = [], removed: readonly string[] = []): string[] =>
  withoutRemoved([...inCode, ...added.filter((n) => !inCode.includes(n))], removed);

/** Full names, without the removed ones. */
export const withoutRemoved = (names: string[], removed: readonly string[] = []): string[] => names.filter((n) => !removed.includes(n));
