import { FULL_NAMES, KNOWN_ROLES, MEMBERS, type MeetingKey } from "./config";
import type { Attendee, Issue, MeetingDoc, MetricFormat, Milestone, RecapInput, Rock, RockStatus, ScorecardRow } from "./types";

/* ── Reading a saved document ─────────────────────────────────────────────
 * A meeting that has nothing saved shows empty lists, never invented content.
 * Unknown keys are kept as they are, so a save writes back everything it read. */

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

export function readDoc(raw: Record<string, unknown> | null | undefined): MeetingDoc {
  const d = raw ?? {};
  return {
    ...d,
    scorecard: asArray<ScorecardRow>(d.scorecard),
    weekEndings: asArray<string>(d.weekEndings),
    rocks: asArray<Rock>(d.rocks),
    headlines: asArray(d.headlines),
    todos: asArray(d.todos),
    issues: asArray<Issue>(d.issues),
    attendees: asArray<Attendee>(d.attendees),
    cascade: typeof d.cascade === "string" ? d.cascade : "",
    vto: d.vto && typeof d.vto === "object" ? (d.vto as MeetingDoc["vto"]) : {},
    seats: asArray(d.seats),
  };
}

/* ── Attendees come from the meeting's own member list ────────────────── */

export function displayName(first: string): string {
  return FULL_NAMES[first] ?? first;
}

/**
 * Who is on the segue page: this meeting's own members, with each person's shared /
 * rating state taken from the saved document by name. (Lovable seeded the same three
 * people into every meeting.)
 */
export function effectiveAttendees(key: MeetingKey, saved: Attendee[]): Attendee[] {
  const byName = new Map(saved.map((a) => [a.name, a]));
  return MEMBERS[key].map((first) => {
    const name = displayName(first);
    const was = byName.get(name);
    const role = was?.role || KNOWN_ROLES[name] || "";
    return was ? { ...was, role } : { id: `att-${first.toLowerCase()}`, name, role, shared: false, rating: null };
  });
}

/* ── Scorecard ──────────────────────────────────────────────────────────── */

/** Newest week first, as indexes into `weeks`. */
export function newestFirst(doc: Pick<MeetingDoc, "scorecard" | "weekEndings">): number[] {
  const n = Math.max(doc.weekEndings.length, ...doc.scorecard.map((r) => r.weeks.length), 0);
  return Array.from({ length: n }, (_, i) => n - 1 - i);
}

/** "04/26/2026" -> "4/26" */
export function shortDate(mmddyyyy: string | undefined): string {
  if (!mmddyyyy) return "";
  const [mm, dd] = mmddyyyy.split("/");
  return mm && dd ? `${Number(mm)}/${Number(dd)}` : mmddyyyy;
}

export function formatValue(v: number | null | undefined, format: MetricFormat): string {
  if (v == null) return "—";
  if (format === "percent") return `${v.toFixed(Math.abs(v) < 10 ? 2 : 1).replace(/\.?0+$/, "")}%`;
  if (format === "currency") {
    if (Math.abs(v) >= 1000) return `$${Math.round(v).toLocaleString("en-US")}`;
    return `$${v.toFixed(2)}`;
  }
  return v.toLocaleString("en-US");
}

export function isMiss(row: ScorecardRow, v: number | null | undefined): boolean {
  if (v == null || row.bidirectional) return false;
  return row.higherIsBetter ? v < row.goalValue : v > row.goalValue;
}

/** How far below the goal still counts as "close": this share of the goal value (percent). A row may carry its own `tolerance`. */
export const DEFAULT_TOLERANCE_PCT = 10;

function tolerancePct(row: ScorecardRow): number {
  const t = row.tolerance;
  return typeof t === "number" && Number.isFinite(t) && t >= 0 ? t : DEFAULT_TOLERANCE_PCT;
}

/**
 * Cell text colour. Green: meets or beats the goal. Black: short of it by no more than the tolerance
 * (default 10% of the goal value, or the row's own `tolerance`). Red: worse than that, and any negative
 * value (as in Lovable). Bidirectional goals count as met, as before.
 */
export type CellTone = "empty" | "negative" | "bad" | "near" | "good";
export function cellTone(row: ScorecardRow, v: number | null | undefined): CellTone {
  if (v == null) return "empty";
  if (v < 0) return "negative";
  if (!isMiss(row, v)) return "good";
  const band = (Math.abs(row.goalValue) * tolerancePct(row)) / 100;
  const shortBy = row.higherIsBetter ? row.goalValue - v : v - row.goalValue;
  return shortBy <= band + 1e-9 ? "near" : "bad";
}

/** What a person typed into a cell: "$1,200", "5.87%", "" (clears). Anything else is not a number. */
export function parseCell(raw: string): { ok: true; value: number | null } | { ok: false } {
  const cleaned = raw.replace(/[$,%\s]/g, "");
  if (cleaned === "") return { ok: true, value: null };
  const n = Number(cleaned);
  return Number.isFinite(n) ? { ok: true, value: n } : { ok: false };
}

/** MM/DD/YYYY + 7 days. */
export function nextWeekEnding(last: string | undefined): string {
  if (!last) return "";
  const [mm, dd, yyyy] = last.split("/").map(Number);
  if (!mm || !dd || !yyyy) return "";
  const d = new Date(Date.UTC(yyyy, mm - 1, dd + 7));
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

export function addWeek(doc: MeetingDoc): MeetingDoc {
  const last = doc.weekEndings[doc.weekEndings.length - 1];
  const weekEndings = last ? [...doc.weekEndings, nextWeekEnding(last)] : doc.weekEndings;
  const target = weekEndings.length || (doc.scorecard[0]?.weeks.length ?? 0) + 1;
  return {
    ...doc,
    weekEndings,
    weekCount: target,
    scorecard: doc.scorecard.map((r) => {
      const weeks = [...r.weeks];
      while (weeks.length < target) weeks.push(null);
      return { ...r, weeks };
    }),
  };
}

export function setCell(doc: MeetingDoc, rowId: string, weekIdx: number, value: number | null): MeetingDoc {
  return {
    ...doc,
    scorecard: doc.scorecard.map((r) => {
      if (r.id !== rowId) return r;
      const weeks = [...r.weeks];
      while (weeks.length <= weekIdx) weeks.push(null);
      weeks[weekIdx] = value;
      return { ...r, weeks };
    }),
  };
}

/* ── Issues ───────────────────────────────────────────────────────────── */

/**
 * Top 3. The room picks the three issues it will solve next and works them in order 1, 2, 3. The pick is the issue's
 * shared `rank`: pressing Top 3 on an issue gives it the next free number; pressing it again takes it out. Solving,
 * reopening, deleting or un-picking an issue closes the gap, so the remaining picks always read 1, 2, 3 and the next
 * press fills the last place.
 *
 * Per-person votes (`votes`) from the earlier ranking are left on the issues as they were but no longer order the list.
 */
export const RANKS = [1, 2, 3] as const;
export type Rank = (typeof RANKS)[number];

const openIssues = (issues: Issue[]) => issues.filter((i) => !i.resolved);
const pickOf = (i: Issue): Rank | undefined => (!i.resolved && RANKS.includes(i.rank as Rank) ? (i.rank as Rank) : undefined);

/** The room's top three as issue id -> 1, 2, 3. */
export function topThree(issues: Issue[]): Map<string, Rank> {
  const picked = openIssues(issues)
    .filter((i) => pickOf(i))
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .slice(0, RANKS.length);
  return new Map(picked.map((i, n) => [i.id, RANKS[n]]));
}

/** Renumbers the picks 1, 2, 3 in their current order; a rank left on a solved issue, or past three, is removed. */
export function compactPicks(issues: Issue[]): Issue[] {
  const top = topThree(issues);
  return issues.map((i) => {
    const want = top.get(i.id);
    if (want) return i.rank === want ? i : { ...i, rank: want };
    return i.rank === undefined ? i : withoutKey(i, "rank");
  });
}

/** Whether pressing Top 3 on this issue would do anything (not when it is solved, or three others are picked). */
export function canPick(issues: Issue[], id: string): boolean {
  const me = issues.find((i) => i.id === id);
  if (!me || me.resolved) return false;
  const top = topThree(issues);
  return top.has(id) || top.size < RANKS.length;
}

/** One press: an unpicked issue takes the next free place; a picked one is taken out and the others move up. */
export function togglePick(issues: Issue[], id: string): Issue[] {
  if (!canPick(issues, id)) return issues;
  const top = topThree(issues);
  if (top.has(id)) return compactPicks(issues.map((i) => (i.id === id ? withoutKey(i, "rank") : i)));
  const next = RANKS[top.size];
  return compactPicks(issues.map((i) => (i.id === id ? { ...i, rank: next } : i)));
}

/** Moves a picked issue one place up or down among the top three. */
export function movePick(issues: Issue[], id: string, dir: -1 | 1): Issue[] {
  const order = [...topThree(issues).keys()];
  const at = order.indexOf(id);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= order.length) return issues;
  [order[at], order[to]] = [order[to], order[at]];
  const want = new Map(order.map((oid, n) => [oid, RANKS[n]]));
  return issues.map((i) => (want.has(i.id) ? { ...i, rank: want.get(i.id) } : i));
}

/** The top three first (1, 2, 3), then the other open issues in added order; solved last. */
export function sortIssues(issues: Issue[]): Issue[] {
  const top = topThree(issues);
  const open = openIssues(issues);
  const ranked = open.filter((i) => top.has(i.id)).sort((a, b) => (top.get(a.id) ?? 0) - (top.get(b.id) ?? 0));
  const rest = open.filter((i) => !top.has(i.id));
  return [...ranked, ...rest, ...issues.filter((i) => i.resolved)];
}

/** Solving or reopening takes the issue out of the top three (the others move up) and drops any old votes. */
export function toggleSolved(issues: Issue[], id: string, session: string): Issue[] {
  return compactPicks(
    issues.map((i) => {
      if (i.id !== id) return i;
      const base = withoutKey(withoutKey(i, "rank"), "votes");
      return i.resolved ? { ...base, resolved: false, resolvedSession: null } : { ...base, resolved: true, resolvedSession: session };
    }),
  );
}

/** Deletes an issue; if it was in the top three, the others move up. */
export function removeIssue(issues: Issue[], id: string): Issue[] {
  return compactPicks(issues.filter((i) => i.id !== id));
}

function withoutKey<T extends object>(o: T, key: string): T {
  const copy = { ...o } as Record<string, unknown>;
  delete copy[key];
  return copy as T;
}

export function searchIssues(issues: Issue[], query: string): Issue[] {
  const q = query.trim().toLowerCase();
  if (!q) return issues;
  return issues.filter((i) => i.title.toLowerCase().includes(q) || (i.notes ?? "").toLowerCase().includes(q));
}

/* ── Rocks ────────────────────────────────────────────────────────────── */

export const ROCK_STATUS_LABEL: Record<RockStatus, string> = { "on-track": "On track", "off-track": "Off track", done: "Done" };
export const ROCK_STATUS_ORDER: RockStatus[] = ["on-track", "off-track", "done"];

/** Owners in Lovable's order: Company, then the meeting's people, then anyone else with a rock. */
export function rockSections(rocks: Rock[], owners: string[], showArchived: boolean): [string, Rock[]][] {
  const order = ["Company", ...owners.filter((o) => o !== "Company")];
  const map = new Map<string, Rock[]>(order.map((o) => [o, []]));
  for (const r of rocks) {
    if (r.archived && !showArchived) continue;
    if (!map.has(r.owner)) map.set(r.owner, []);
    map.get(r.owner)!.push(r);
  }
  return [...map].filter(([o, list]) => order.includes(o) || list.length > 0);
}

/** A copy for another owner: fresh ids, milestones unticked. */
export function duplicateRock(rock: Rock, owner: string, newId: () => string): Rock {
  return {
    ...rock,
    id: newId(),
    owner,
    lead: owner === "Company" ? rock.lead : undefined,
    milestones: rock.milestones.map((m: Milestone) => ({ ...m, id: newId(), done: false })),
  };
}

/* ── To-dos ───────────────────────────────────────────────────────────── */

/** "send the deck @Marissa" -> owner Marissa Lempka, text "send the deck". */
export function parseMention(raw: string, candidates: string[]): { text: string; owner?: string } {
  const m = raw.match(/@([A-Za-z][A-Za-z\-']{0,30})/);
  if (!m) return { text: raw };
  const tag = m[1].toLowerCase();
  const match = candidates.find((p) => p.toLowerCase().startsWith(tag));
  if (!match) return { text: raw };
  return { text: raw.replace(m[0], "").replace(/\s{2,}/g, " ").trim(), owner: match };
}

export function isOverdue(t: { done: boolean; dueDate?: string }, today: string): boolean {
  return !t.done && !!t.dueDate && t.dueDate < today;
}

/** Overdue first, then open, then done. */
export function sortTodos<T extends { done: boolean; dueDate?: string }>(todos: T[], today: string): T[] {
  const rank = (t: T) => (isOverdue(t, today) ? 0 : t.done ? 2 : 1);
  return [...todos].sort((a, b) => rank(a) - rank(b));
}

/* ── Ids ──────────────────────────────────────────────────────────────── */

let counter = 0;
/** A short unique id for new items (Lovable used random 8-character strings). */
export function newItemId(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/* ── Concluding a meeting ─────────────────────────────────────────────── */

/** The meeting's recap: ratings, outstanding to-dos, and only the issues solved in this session. */
export function buildRecap(doc: MeetingDoc, attendees: Attendee[], sessionKey: string, sessionId: string, durationSeconds = 0): RecapInput {
  const rated = attendees.filter((a) => a.rating != null);
  const ratingAvg = rated.length ? rated.reduce((sum, a) => sum + (a.rating ?? 0), 0) / rated.length : null;
  return {
    sessionId,
    cascade: doc.cascade,
    ratingAvg,
    durationSeconds,
    attendees: attendees.map((a) => ({ name: a.name, rating: a.rating })),
    openTodos: doc.todos.filter((t) => !t.done),
    resolvedIssues: doc.issues.filter((i) => i.resolved && (i.resolvedSession ?? null) === sessionKey).map((i) => i.title),
  };
}

/** After a recap is saved its solved issues move to that session, so they never appear in a later recap. */
export function markRecapped(issues: Issue[], sessionKey: string, sessionId: string): Issue[] {
  return issues.map((i) => (i.resolved && (i.resolvedSession ?? null) === sessionKey ? { ...i, resolvedSession: sessionId } : i));
}

/** "2026-10-26T16:23:24Z" -> "Oct 26, 2026" (UTC, so every viewer sees the same date). */
export function formatHeld(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function formatDuration(seconds: number): string {
  if (!seconds) return "—";
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
