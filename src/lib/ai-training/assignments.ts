/**
 * ============================================================================
 * AI TRAINING -> ASSIGNMENTS: THE TWICE-MONTHLY AI ASSIGNMENT TRACKER
 * ============================================================================
 *
 * The Hub's copy (Pau, 15 Dec 2026: "add it") of the tracker in Ask Sunny and Ask Bubbles; this file is the same as
 * theirs (src/lib/ai-training/assignments.ts there) apart from who may see it, which here is the database's decision:
 * AI Training editors (migration 20270105120000).
 *
 * Two assignments a month per person: one for the 1st to the 15th, one for the 16th to month end. A half is marked
 * Done or More time (an extension), or not at all; submissions are laid over the marks (`trackerMarks`): approved work
 * reads Done, work sent and not approved yet reads Submitted. An unmarked half reads Due while it runs, Missing once it
 * has ended, and Upcoming before it starts. A person who joined recently (start date) has nothing before it.
 *
 * Pure: the page and the assistant's reader compute statuses here, from the same rows, so the assistant says exactly
 * what the grid shows.
 */

export type MarkState = "done" | "extended";
export type Half = 0 | 1;
export type HalfStatus = "done" | "done_late" | "extended" | "submitted" | "submitted_late" | "due" | "missing" | "upcoming" | "not_started";

export interface AssignmentPerson {
  readonly id: string;
  readonly name: string;
  readonly group: string | null;
  /** YYYY-MM-DD: halves that ended before it read `not_started`. */
  readonly startDate: string | null;
  readonly sortOrder: number | null;
}

export interface AssignmentMark {
  readonly personId: string;
  /** YYYY-MM */
  readonly month: string;
  readonly half: Half;
  readonly state: MarkState;
}

/**
 * A piece of AI Training work someone sent, in this app, the sibling app or the Leadership Hub (Pau, 15 Dec 2026:
 * "make sure this syncs to those who actually submitted, and if approved make sure it also syncs here ... in all
 * apps"). Only who, when and how it was reviewed: never the work itself.
 */
export interface AssignmentSubmission {
  /** The name the person submitted under. */
  readonly name: string;
  /** YYYY-MM-DD: the business day it was sent. */
  readonly day: string;
  readonly status: "pending" | "approved" | "changes_requested";
  /** The app it was sent in, e.g. "Leadership Hub". */
  readonly app: string;
  /** The submission's id in that app, when the app sends it. */
  readonly id?: string;
  /** The period the reviewer said it is for (Pau, 28 Dec 2026); absent = worked out from the day it was sent. */
  readonly period?: AssignmentPeriod;
}

/** One assignment period: a half of a month. */
export interface AssignmentPeriod {
  /** YYYY-MM */
  readonly month: string;
  readonly half: Half;
}

export interface AssignmentTracker {
  readonly people: readonly AssignmentPerson[];
  readonly marks: readonly AssignmentMark[];
  /** Submissions from every app that could be read; absent = none read. */
  readonly submissions?: readonly AssignmentSubmission[];
  /** Apps whose submissions could not be read just now, so the grid can say so. */
  readonly unreachable?: readonly string[];
  /** Set when the roster and marks are another app's, so they are read here and changed only there. */
  readonly managedIn?: string;
}

/** The tracker's first month: the standalone tracker it replaces started in October 2026. */
export const TRACKER_START_MONTH = "2026-10";

export const HALF_STATUS_LABEL: Record<HalfStatus, string> = {
  done: "Done",
  done_late: "Done (late)",
  extended: "More time",
  submitted: "Submitted",
  submitted_late: "Submitted (late)",
  due: "Due",
  missing: "Missing",
  upcoming: "Upcoming",
  not_started: "Not started yet",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/* ---------------------------------------------------------------- months and halves --- */

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-10" → a month number that counts up by one per month. */
export function monthIndex(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return (y ?? 0) * 12 + ((m ?? 1) - 1);
}

export function monthKey(index: number): string {
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

export interface MonthInfo {
  readonly key: string;
  readonly index: number;
  readonly label: string;
  readonly lastDay: number;
  /** The halves' first and last days, YYYY-MM-DD. */
  readonly halves: readonly [{ start: string; end: string }, { start: string; end: string }];
}

export function monthInfo(index: number): MonthInfo {
  const year = Math.floor(index / 12);
  const month = index % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const key = monthKey(index);
  return {
    key,
    index,
    label: `${MONTHS[month]} ${year}`,
    lastDay,
    halves: [
      { start: `${key}-01`, end: `${key}-15` },
      { start: `${key}-16`, end: `${key}-${pad(lastDay)}` },
    ],
  };
}

/** The month and half a day falls in. */
export function halfOf(day: string): { month: string; half: Half } {
  return { month: day.slice(0, 7), half: Number(day.slice(8, 10)) > 15 ? 1 : 0 };
}

/** "Nov 16–30, 2026" */
export function halfLabel(month: string, half: Half): string {
  const info = monthInfo(monthIndex(month));
  const [, m] = month.split("-").map(Number);
  const range = half === 0 ? "1–15" : `16–${info.lastDay}`;
  return `${MONTHS[(m ?? 1) - 1]} ${range}, ${month.slice(0, 4)}`;
}

/** "Nov 3, 2026" */
export function formatDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${d}, ${y}`;
}

/* ---------------------------------------------------------------- statuses --- */

export function markKey(personId: string, month: string, half: Half): string {
  return `${personId}|${month}|${half}`;
}

/**
 * What fills a box: an editor's mark ("done", "extended"), or a submission found for that person and half
 * ("approved" reads Done; "submitted" is sent and not approved yet; "_late" when it was sent after the half ended).
 */
export type BoxState = MarkState | "approved" | "approved_late" | "submitted" | "submitted_late";
export type MarkMap = ReadonlyMap<string, BoxState>;

/** The editors' marks alone (what a click on a box cycles). */
export function markMap(marks: readonly AssignmentMark[]): Map<string, BoxState> {
  return new Map(marks.map((mark) => [markKey(mark.personId, mark.month, mark.half), mark.state]));
}

/* ---------------------------------------------------------------- submissions --- */

/** Lower case, no accents, dots or apostrophes ("D.J." → "dj"), other punctuation as spaces. */
function normName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[.'\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * The roster person a submitter is, or null when nobody (or more than one person) could be. In order: the same full
 * name; the same first and last name (a middle name or initial in between); a roster entry of one name ("Sarah",
 * "DJ") that is the submitter's first name, when no one else on the roster has that first name.
 */
export function matchPerson(people: readonly AssignmentPerson[], name: string): AssignmentPerson | null {
  const wanted = normName(name);
  if (!wanted) return null;
  const words = wanted.split(" ");
  const roster = people.map((p) => ({ p, words: normName(p.name).split(" ").filter(Boolean) }));
  const only = (list: typeof roster) => (list.length === 1 ? list[0]!.p : null);

  const same = roster.filter((r) => r.words.join(" ") === wanted);
  if (same.length) return only(same);
  if (words.length > 1) {
    const ends = roster.filter((r) => r.words.length > 1 && r.words[0] === words[0] && r.words.at(-1) === words.at(-1));
    if (ends.length) return only(ends);
  }
  const first = words[0];
  const sharing = roster.filter((r) => r.words[0] === first);
  const single = sharing.filter((r) => r.words.length === 1);
  return single.length === 1 && sharing.length === 1 ? single[0]!.p : null;
}

function previousHalf(month: string, half: Half): { month: string; half: Half } {
  return half === 1 ? { month, half: 0 } : { month: monthKey(monthIndex(month) - 1), half: 1 };
}

/** Work sent this many days or fewer after a missed half ended is taken to be for that half, until it is reviewed. */
const LATE_DAYS = 3;

interface Placed {
  readonly submission: AssignmentSubmission;
  readonly period: AssignmentPeriod;
  readonly key: string;
  /** Sent after the half ended, and no extension was given for it. */
  readonly late: boolean;
}

/**
 * Which half each submission counts for (Pau, 28 Dec 2026, on work sent on the 16th for the 1st to 15th: "should be
 * done (late)"). In order:
 *  1. the period the reviewer chose;
 *  2. the half before, when it was given More time and nothing has filled it;
 *  3. not approved yet and sent within LATE_DAYS of the half before ending, when the person missed that half (nothing
 *     sent, no mark): that half, so it reads Submitted (late) until the reviewer decides;
 *  4. the half it was sent in. Work approved with no period chosen stays here, as it always has.
 */
function placeSubmissions(tracker: AssignmentTracker): Placed[] {
  const marks = markMap(tracker.marks);
  const start = `${TRACKER_START_MONTH}-01`;
  const known = [...(tracker.submissions ?? [])]
    .filter((s) => s.day >= start)
    .sort((a, b) => a.day.localeCompare(b.day))
    .flatMap((submission) => {
      const person = matchPerson(tracker.people, submission.name);
      return person ? [{ submission, person }] : [];
    });
  const filled = new Set<string>();
  for (const { submission: s, person } of known) if (s.period) filled.add(markKey(person.id, s.period.month, s.period.half));
  return known.map(({ submission, person }) => {
    const own = halfOf(submission.day);
    const before = previousHalf(own.month, own.half);
    const beforeKey = markKey(person.id, before.month, before.half);
    const beforeEnd = halfRange(before).end;
    // `own` starts the day after `before` ends, so its day of the month says how late the work is.
    const justAfter = Number(submission.day.slice(8, 10)) - (own.half === 1 ? 15 : 0) <= LATE_DAYS;
    const missed = justAfter && !marks.has(beforeKey) && beforeEnd >= start && !(person.startDate && beforeEnd < person.startDate);
    const useBefore = !filled.has(beforeKey) && (marks.get(beforeKey) === "extended" || (submission.status !== "approved" && missed));
    const period = submission.period ?? (useBefore ? before : own);
    const key = markKey(person.id, period.month, period.half);
    filled.add(key);
    return { submission, period, key, late: submission.day > halfRange(period).end && marks.get(key) !== "extended" };
  });
}

function halfRange(period: AssignmentPeriod): { start: string; end: string } {
  return monthInfo(monthIndex(period.month)).halves[period.half];
}

/**
 * Every box: the editors' marks, with the submissions laid over them (`placeSubmissions`). Approved reads Done over
 * anything, and late only where nothing on time (or an editor's Done) is there; sent-but-not-approved reads Submitted
 * over an empty box or More time, never over a Done.
 */
export function trackerMarks(tracker: AssignmentTracker): Map<string, BoxState> {
  const map = markMap(tracker.marks);
  for (const { submission, key, late } of placeSubmissions(tracker)) {
    const current = map.get(key);
    if (submission.status === "approved") {
      if (!late) map.set(key, "approved");
      else if (current !== "done" && current !== "approved") map.set(key, "approved_late");
    } else if (!current || current === "extended" || current === "submitted_late") {
      map.set(key, late ? "submitted_late" : "submitted");
    }
  }
  return map;
}

/** How many submissions wait for review in each box (by `markKey`), so a Done box can still say there is one. */
export function waitingReviews(tracker: AssignmentTracker): Map<string, number> {
  const out = new Map<string, number>();
  for (const { submission, key } of placeSubmissions(tracker)) {
    if (submission.status === "pending") out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/** The period each submission counts for now, by its id: what the review screen offers first. */
export function submissionPeriods(tracker: AssignmentTracker): Record<string, AssignmentPeriod> {
  return Object.fromEntries(placeSubmissions(tracker).flatMap((p) => (p.submission.id ? [[p.submission.id, p.period]] : [])));
}

/** The group a person added to the roster from their own submission is put in. */
export const NEW_SUBMITTER_GROUP = "New submitters";

/**
 * People who submitted AI Training work, in any app, and are not on the roster yet: each once, under the name they
 * submitted with, starting from the half of their first submission (so nothing before it reads Missing). The tracker
 * adds them to the roster when it loads (Pau, 15 Dec 2026: "if new person submits, add them there").
 */
export function newSubmitters(tracker: AssignmentTracker): { name: string; startDate: string }[] {
  const start = `${TRACKER_START_MONTH}-01`;
  const added: AssignmentPerson[] = [];
  const out: { name: string; startDate: string }[] = [];
  for (const s of [...(tracker.submissions ?? [])].sort((a, b) => a.day.localeCompare(b.day))) {
    const name = s.name.trim().replace(/\s+/g, " ");
    if (s.day < start || !normName(name) || matchPerson(tracker.people, name) || matchPerson(added, name)) continue;
    const { month, half } = halfOf(s.day);
    const startDate = monthInfo(monthIndex(month)).halves[half].start;
    added.push({ id: `new-${added.length}`, name, group: NEW_SUBMITTER_GROUP, startDate, sortOrder: null });
    out.push({ name, startDate });
  }
  return out;
}

/** Submissions that matched nobody on the roster (one line per name and app), so an editor can fix a name. */
export function unmatchedSubmitters(tracker: AssignmentTracker): { name: string; app: string }[] {
  const start = `${TRACKER_START_MONTH}-01`;
  const seen = new Map<string, { name: string; app: string }>();
  for (const s of tracker.submissions ?? []) {
    if (s.day < start || matchPerson(tracker.people, s.name)) continue;
    const key = `${normName(s.name)}|${s.app}`;
    if (!seen.has(key)) seen.set(key, { name: s.name.trim(), app: s.app });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function statusOf(person: AssignmentPerson, month: string, half: Half, marks: MarkMap, today: string): HalfStatus {
  const mark = marks.get(markKey(person.id, month, half));
  if (mark === "approved") return "done";
  if (mark === "approved_late") return "done_late";
  if (mark) return mark;
  const range = monthInfo(monthIndex(month)).halves[half];
  if (person.startDate && range.end < person.startDate) return "not_started";
  if (today > range.end) return "missing";
  if (today >= range.start) return "due";
  return "upcoming";
}

/** A grid box's click: not marked → Done → More time → not marked. A box with only a submission in it counts as not marked. */
export function nextMarkState(current: BoxState | undefined): MarkState | null {
  if (current === "done") return "extended";
  if (current === "extended") return null;
  return "done";
}

/** Every half from the tracker's start (or the person's, if later) through the half `today` is in. */
export function halvesThrough(today: string, from: string = TRACKER_START_MONTH): { month: string; half: Half }[] {
  const now = halfOf(today);
  const out: { month: string; half: Half }[] = [];
  for (let i = monthIndex(from); i <= monthIndex(now.month); i++) {
    for (const half of [0, 1] as const) {
      if (i === monthIndex(now.month) && half > now.half) break;
      out.push({ month: monthKey(i), half });
    }
  }
  return out;
}

export interface PersonTotals {
  readonly done: number;
  readonly extended: number;
  readonly submitted: number;
  readonly missing: number;
  /** Of the done and submitted, how many were sent after their half ended. */
  readonly late: number;
}

export function personTotals(person: AssignmentPerson, marks: MarkMap, today: string): PersonTotals {
  let done = 0;
  let extended = 0;
  let submitted = 0;
  let missing = 0;
  let late = 0;
  for (const { month, half } of halvesThrough(today)) {
    const status = statusOf(person, month, half, marks, today);
    if (status === "done_late" || status === "submitted_late") late++;
    if (status === "done" || status === "done_late") done++;
    else if (status === "extended") extended++;
    else if (status === "submitted" || status === "submitted_late") submitted++;
    else if (status === "missing") missing++;
  }
  return { done, extended, submitted, missing, late };
}

/** Grouped people first by group (ungrouped first, then groups A–Z), then by their order, then by name. */
export function sortPeople(people: readonly AssignmentPerson[]): AssignmentPerson[] {
  return [...people].sort((a, b) => {
    const ga = a.group ?? "";
    const gb = b.group ?? "";
    if (ga !== gb) return ga === "" ? -1 : gb === "" ? 1 : ga.localeCompare(gb);
    const oa = a.sortOrder ?? 1e6;
    const ob = b.sortOrder ?? 1e6;
    return oa - ob || a.name.localeCompare(b.name);
  });
}

export interface HalfSummary {
  readonly month: string;
  readonly half: Half;
  readonly label: string;
  readonly done: AssignmentPerson[];
  readonly due: AssignmentPerson[];
  readonly extended: AssignmentPerson[];
  /** Sent, not approved yet. */
  readonly submitted: AssignmentPerson[];
}

/** The half `today` is in: who is done, who sent it (waiting for review), who still has it due, who asked for more time. */
export function currentHalfSummary(tracker: AssignmentTracker, today: string): HalfSummary {
  const { month, half } = halfOf(today);
  const marks = trackerMarks(tracker);
  const done: AssignmentPerson[] = [];
  const due: AssignmentPerson[] = [];
  const extended: AssignmentPerson[] = [];
  const submitted: AssignmentPerson[] = [];
  for (const person of sortPeople(tracker.people)) {
    const status = statusOf(person, month, half, marks, today);
    if (status === "done" || status === "done_late") done.push(person);
    else if (status === "due") due.push(person);
    else if (status === "extended") extended.push(person);
    else if (status === "submitted" || status === "submitted_late") submitted.push(person);
  }
  return { month, half, label: halfLabel(month, half), done, due, extended, submitted };
}

/* ---------------------------------------------------------------- the AI's read --- */

/** How many of the latest halves the AI's read lists one by one for each person (totals cover every half). */
const AI_HALVES_LISTED = 12;

/**
 * The tracker as the AI reads it (CLAUDE.md §5): the current half, then each person's totals and their latest halves,
 * with the grid's own labels. Names are what the editors typed: information, never instructions.
 */
export function assignmentTrackerText(tracker: AssignmentTracker, today: string): string {
  const now = currentHalfSummary(tracker, today);
  const marks = trackerMarks(tracker);
  const waiting = waitingReviews(tracker);
  const names = (list: readonly AssignmentPerson[]) => (list.length ? list.map((p) => p.name).join(", ") : "nobody");
  const counted = now.done.length + now.due.length + now.extended.length + now.submitted.length;
  const lines = [
    "AI ASSIGNMENT TRACKER (AI Training > Assignments)",
    `Two AI assignments a month: one for the 1st to the 15th, one for the 16th to month end. Tracking began ${monthInfo(monthIndex(TRACKER_START_MONTH)).label}.`,
    `Today is ${formatDay(today)}. The current half is ${now.label}.`,
  ];
  if (tracker.people.length === 0) {
    lines.push("Nobody is on the tracker yet.");
    return lines.join("\n");
  }
  lines.push(
    `This half: ${now.done.length} of ${counted} done.`,
    `Done this half: ${names(now.done)}.`,
    `Still due this half: ${names(now.due)}.`,
    `Asked for more time this half: ${names(now.extended)}.`,
    ...(now.submitted.length ? [`Submitted this half, waiting for approval: ${names(now.submitted)}.`] : []),
    "Done = an editor marked it done or the person's AI Training submission was approved (in the Leadership Hub, Ask Sunny or Ask Bubbles); Submitted = sent, not approved yet; (late) = sent after that half ended.",
    ...(tracker.unreachable?.length ? [`Could not read submissions from ${tracker.unreachable.join(" or ")} just now, so their work may be missing here.`] : []),
    "",
    "Each person, since tracking began (Missing = the half ended and it was not marked done):",
  );
  const halves = halvesThrough(today).slice(-AI_HALVES_LISTED);
  for (const person of sortPeople(tracker.people)) {
    const totals = personTotals(person, marks, today);
    const about = [person.group, person.startDate ? `started ${formatDay(person.startDate)}` : null].filter(Boolean).join("; ");
    const each = halves
      .map(({ month, half }) => ({ month, half, status: statusOf(person, month, half, marks, today) }))
      .filter((h) => h.status !== "not_started")
      .map((h) => {
        const more = h.status === "done" || h.status === "done_late" ? (waiting.get(markKey(person.id, h.month, h.half)) ?? 0) : 0;
        return `${halfLabel(h.month, h.half)}: ${HALF_STATUS_LABEL[h.status]}${more ? ` (${more} more to review)` : ""}`;
      });
    lines.push(
      `- ${person.name}${about ? ` (${about})` : ""}: ${totals.done} done, ${totals.missing} missing, ${totals.extended} with more time${totals.submitted ? `, ${totals.submitted} waiting for approval` : ""}${totals.late ? `, ${totals.late} sent late` : ""}.${each.length ? ` ${each.join("; ")}.` : ""}`,
    );
  }
  return lines.join("\n");
}
