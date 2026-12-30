/**
 * ============================================================================
 * AI TRAINING -> ASSIGNMENTS: THE TWICE-MONTHLY AI ASSIGNMENT TRACKER
 * ============================================================================
 *
 * The Hub's copy (Pau, 15 Dec 2026: "add it") of the tracker in Ask Sunny and Ask Bubbles; this file is the same as
 * theirs (src/lib/ai-training/assignments.ts there) apart from who may see it, which here is the database's decision:
 * AI Training editors (migration 20270105120000).
 *
 * Two assignments a month per person: one for the 1st to the 15th, one for the 16th to month end; a weekly person has one
 * a week, Monday to Sunday. THE RULES (AI Training reviewer, 29 Dec 2026):
 *  - A person owes one submission per period, whatever lesson they are on. Work sent while an earlier period is missed
 *    fills the oldest missed one first (`placeSubmissions`); the reviewer can choose another period.
 *  - A period reads Done once its submission is approved, Submitted until then. Work done outside the apps can be marked
 *    Done by hand.
 *  - Late goes by the day the work was SENT, against the period's end or its extension's new due date.
 *  - More time is an extension: when it was asked for, the new due date and who approved it. Past that date it is Missing.
 * A person who joined recently (start date) has nothing before it.
 *
 * Pure: the page and the assistant's reader compute statuses here, from the same rows, so the assistant says exactly
 * what the grid shows.
 */

export type MarkState = "done" | "extended";
export type Half = 0 | 1;
export type HalfStatus = "done" | "done_late" | "extended" | "submitted" | "submitted_late" | "due" | "missing" | "upcoming" | "not_started";

/** How often a person has an assignment: each half of a month, or each week. */
export type Cadence = "half" | "week";

export interface AssignmentPerson {
  readonly id: string;
  readonly name: string;
  readonly group: string | null;
  /** YYYY-MM-DD: periods that ended before it read `not_started`. */
  readonly startDate: string | null;
  readonly sortOrder: number | null;
  /** Absent = "half". */
  readonly cadence?: Cadence;
}

export interface HalfPeriod {
  /** YYYY-MM */
  readonly month: string;
  readonly half: Half;
}
export interface WeekPeriod {
  /** The week's Monday, YYYY-MM-DD. */
  readonly week: string;
}
/** One assignment period: a half of a month or, for a weekly person, a week. */
export type AssignmentPeriod = HalfPeriod | WeekPeriod;

/** An extension's own facts (YYYY-MM-DD days); null when they were not recorded. */
export interface Extension {
  readonly requestedOn: string | null;
  readonly dueOn: string | null;
  readonly approvedBy: string | null;
}

/** An editor's mark. One marked Done after an extension keeps the extension. */
export interface AssignmentMark {
  readonly personId: string;
  readonly period: AssignmentPeriod;
  readonly state: MarkState;
  readonly extension?: Extension;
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
  /** The moment it was sent (ISO), so two pieces sent on one day, in any apps, keep their order. */
  readonly sentAt?: string;
  /** The app it was sent in, e.g. "Leadership Hub". */
  readonly app: string;
  /** The submission's id in that app, when the app sends it. */
  readonly id?: string;
  /** The period the reviewer said it is for (Pau, 28 Dec 2026); absent = worked out from the day it was sent. */
  readonly period?: AssignmentPeriod;
}

/** One change to the tracker, for the change history (kept by the database). */
export interface AssignmentChange {
  readonly id: string;
  /** ISO time. */
  readonly at: string;
  /** Who made it; null = set up outside the Hub's screens. */
  readonly by: string | null;
  readonly personId: string | null;
  readonly personName: string | null;
  readonly submissionId: string | null;
  readonly period: AssignmentPeriod | null;
  /** What changed, in words: before and after. */
  readonly before: string;
  readonly after: string;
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
  /** The latest changes, newest first; absent where they are not shown. */
  readonly changes?: readonly AssignmentChange[];
}

/** The tracker's first month: the standalone tracker it replaces started in October 2026. */
export const TRACKER_START_MONTH = "2026-10";

export const HALF_STATUS_LABEL: Record<HalfStatus, string> = {
  done: "Done",
  done_late: "Done, late",
  extended: "More time",
  submitted: "Submitted",
  submitted_late: "Submitted, late",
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

/* ---------------------------------------------------------------- periods --- */

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The Monday of a day's week. Weeks run Monday to Sunday. */
export function weekOf(day: string): string {
  return addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
}

export const cadenceOf = (person: AssignmentPerson): Cadence => person.cadence ?? "half";

export function periodAt(day: string, cadence: Cadence): AssignmentPeriod {
  return cadence === "week" ? { week: weekOf(day) } : halfOf(day);
}

/** "2026-12|0", or "week|2026-12-21". */
export function periodKey(period: AssignmentPeriod): string {
  return "week" in period ? `week|${period.week}` : `${period.month}|${period.half}`;
}

/** The period's first and last days. */
export function periodRange(period: AssignmentPeriod): { start: string; end: string } {
  return "week" in period ? { start: period.week, end: addDays(period.week, 6) } : monthInfo(monthIndex(period.month)).halves[period.half];
}

/** "Dec 1–15, 2026", or "Week of Dec 21–27, 2026". */
export function periodLabel(period: AssignmentPeriod): string {
  if (!("week" in period)) return halfLabel(period.month, period.half);
  const { start, end } = periodRange(period);
  const day = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
  if (start.slice(0, 7) === end.slice(0, 7)) return `Week of ${day(start)}–${Number(end.slice(8, 10))}, ${end.slice(0, 4)}`;
  if (start.slice(0, 4) === end.slice(0, 4)) return `Week of ${day(start)}–${day(end)}, ${end.slice(0, 4)}`;
  return `Week of ${formatDay(start)}–${formatDay(end)}`;
}

/** Every period from the tracker's start through the one `today` is in, oldest first. */
export function periodsThrough(today: string, cadence: Cadence): AssignmentPeriod[] {
  if (cadence === "half") return halvesThrough(today);
  const out: AssignmentPeriod[] = [];
  for (let week = weekOf(`${TRACKER_START_MONTH}-01`); week <= today; week = addDays(week, 7)) out.push({ week });
  return out;
}

/* ---------------------------------------------------------------- statuses --- */

export function boxKey(personId: string, period: AssignmentPeriod): string {
  return `${personId}|${periodKey(period)}`;
}

/** A submission as it sits in a box. */
export interface PlacedSubmission {
  readonly submission: AssignmentSubmission;
  /** Sent after the period's end, or after its extension's new due date. */
  readonly late: boolean;
}

/** One person's period: the editor's mark, its extension, and the work sent for it (oldest first). */
export interface Box {
  readonly markedDone: boolean;
  readonly extension: Extension | null;
  readonly submissions: readonly PlacedSubmission[];
}
export type Boxes = ReadonlyMap<string, Box>;

const EMPTY_BOX: Box = { markedDone: false, extension: null, submissions: [] };
export const boxOf = (boxes: Boxes, person: AssignmentPerson, period: AssignmentPeriod): Box => boxes.get(boxKey(person.id, period)) ?? EMPTY_BOX;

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

const NO_FACTS: Extension = { requestedOn: null, dueOn: null, approvedBy: null };

/** The mark's extension, if it has one. */
export function extensionOf(mark: AssignmentMark): Extension | null {
  return mark.extension ?? (mark.state === "extended" ? NO_FACTS : null);
}

/** The last day work counts as on time; null when an extension has no new date (then nothing is late). */
function lastDay(period: AssignmentPeriod, extension: Extension | null): string | null {
  const { end } = periodRange(period);
  if (!extension) return end;
  return extension.dueOn === null ? null : extension.dueOn > end ? extension.dueOn : end;
}

/**
 * Which period each submission counts for (AI Training reviewer, 29 Dec 2026: "If they have a missed half, their next submission
 * fills that one first"). Oldest work first:
 *  1. the period the reviewer chose;
 *  2. the period it was sent in, when an editor marked that one Done by hand and no other work is in it: that mark is
 *     about this work;
 *  3. the oldest period that ended before the work was sent with nothing in it (an unfilled extension counts);
 *  4. the period it was sent in.
 * Work sent back for changes leaves its period open, so the next piece fills it, and stays there itself when that piece
 * is approved for the period: it never moves on to one that is still owed.
 */
function placeSubmissions(tracker: AssignmentTracker): { personId: string; period: AssignmentPeriod; placed: PlacedSubmission }[] {
  const start = `${TRACKER_START_MONTH}-01`;
  const marks = new Map(tracker.marks.map((m) => [boxKey(m.personId, m.period), m]));
  const known = [...(tracker.submissions ?? [])]
    .filter((s) => s.day >= start)
    .sort((a, b) => a.day.localeCompare(b.day) || (a.sentAt && b.sentAt ? Date.parse(a.sentAt) - Date.parse(b.sentAt) : 0))
    .flatMap((submission) => {
      const person = matchPerson(tracker.people, submission.name);
      if (!person) return [];
      // A period chosen while the person had the other cadence says nothing about this one.
      const chosen = submission.period && "week" in submission.period === (cadenceOf(person) === "week") ? submission.period : null;
      return [{ submission, person, chosen }];
    });
  const filled = new Set<string>();
  for (const k of known) if (k.chosen && k.submission.status !== "changes_requested") filled.add(boxKey(k.person.id, k.chosen));
  const filledBefore = new Set<string>();
  return known.map(({ submission, person, chosen }) => {
    const taken = submission.status === "changes_requested" ? filledBefore : filled;
    const cadence = cadenceOf(person);
    const own = periodAt(submission.day, cadence);
    const markedDone = (p: AssignmentPeriod) => marks.get(boxKey(person.id, p))?.state === "done";
    const missed = () =>
      periodsThrough(submission.day, cadence).find((p) => {
        const { end } = periodRange(p);
        return end < submission.day && !(person.startDate && end < person.startDate) && !markedDone(p) && !taken.has(boxKey(person.id, p));
      });
    const ownKey = boxKey(person.id, own);
    const period = chosen ?? (markedDone(own) && !taken.has(ownKey) ? own : (missed() ?? own));
    const key = boxKey(person.id, period);
    if (submission.status !== "changes_requested") {
      filled.add(key);
      filledBefore.add(key);
    }
    const mark = marks.get(key);
    const last = lastDay(period, mark ? extensionOf(mark) : null);
    return { personId: person.id, period, placed: { submission, late: last !== null && submission.day > last } };
  });
}

/** Every box with something in it: the editors' marks, with the submissions laid over them. */
export function trackerBoxes(tracker: AssignmentTracker): Map<string, Box> {
  const boxes = new Map<string, Box>();
  for (const mark of tracker.marks) {
    boxes.set(boxKey(mark.personId, mark.period), { markedDone: mark.state === "done", extension: extensionOf(mark), submissions: [] });
  }
  for (const { personId, period, placed } of placeSubmissions(tracker)) {
    const key = boxKey(personId, period);
    const box = boxes.get(key) ?? EMPTY_BOX;
    boxes.set(key, { ...box, submissions: [...box.submissions, placed] });
  }
  return boxes;
}

/** How many of a box's submissions wait for review. */
export const toReview = (box: Box): number => box.submissions.filter((p) => p.submission.status === "pending").length;

/** The work a box's status is about: approved, else waiting for review, else what was sent back for changes. */
function deciding(box: Box): readonly PlacedSubmission[] {
  for (const status of ["approved", "pending"] as const) {
    const work = box.submissions.filter((p) => p.submission.status === status);
    if (work.length) return work;
  }
  return box.submissions;
}

/**
 * Every day work in a box was sent, each day once, oldest first (Pau, 30 Dec 2026: "add all submission date like sent
 * dec 16").
 */
export function sentDays(box: Box): string[] {
  return [...new Set(box.submissions.map((p) => p.submission.day))].sort();
}

/** The day the work a late box is about was sent; null when the box is not late. */
export function lateDay(box: Box, status: HalfStatus): string | null {
  if (status !== "done_late" && status !== "submitted_late") return null;
  return deciding(box)[0]?.submission.day ?? null;
}

/** The period each submission counts for now, by its id: what the review screen offers first. */
export function submissionPeriods(tracker: AssignmentTracker): Record<string, AssignmentPeriod> {
  return Object.fromEntries(placeSubmissions(tracker).flatMap(({ period, placed }) => (placed.submission.id ? [[placed.submission.id, period]] : [])));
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

/**
 * A box's status. Approved work decides first (on time, else late); then an editor's Done; then work waiting for review;
 * then an extension that has not run out; then the calendar.
 */
export function statusOf(person: AssignmentPerson, period: AssignmentPeriod, boxes: Boxes, today: string): HalfStatus {
  const box = boxOf(boxes, person, period);
  const work = deciding(box);
  const onTime = work.some((p) => !p.late);
  if (work[0]?.submission.status === "approved") return onTime ? "done" : "done_late";
  if (box.markedDone) return "done";
  if (work.length) return onTime ? "submitted" : "submitted_late";
  const last = lastDay(period, box.extension);
  if (box.extension && (last === null || today <= last)) return "extended";
  const range = periodRange(period);
  if (person.startDate && range.end < person.startDate) return "not_started";
  if (today > range.end) return "missing";
  if (today >= range.start) return "due";
  return "upcoming";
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
  readonly submitted: number;
  readonly missing: number;
  /** Of the done and submitted, how many were sent late. */
  readonly late: number;
  /** Periods given more time, whatever became of them. */
  readonly extended: number;
}

export function personTotals(person: AssignmentPerson, boxes: Boxes, today: string): PersonTotals {
  const totals = { done: 0, submitted: 0, missing: 0, late: 0, extended: 0 };
  for (const period of periodsThrough(today, cadenceOf(person))) {
    const status = statusOf(person, period, boxes, today);
    if (status === "done_late" || status === "submitted_late") totals.late++;
    if (status === "done" || status === "done_late") totals.done++;
    else if (status === "submitted" || status === "submitted_late") totals.submitted++;
    else if (status === "missing") totals.missing++;
    if (boxOf(boxes, person, period).extension) totals.extended++;
  }
  return totals;
}

/** How many submissions a period has, over these people. */
export function submissionCount(people: readonly AssignmentPerson[], period: AssignmentPeriod, boxes: Boxes): number {
  return people.reduce((n, person) => n + boxOf(boxes, person, period).submissions.length, 0);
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

export interface PeriodSummary {
  readonly period: AssignmentPeriod;
  readonly label: string;
  /** Everyone with an assignment this period. */
  readonly counted: number;
  readonly done: AssignmentPerson[];
  readonly due: AssignmentPerson[];
  readonly extended: AssignmentPerson[];
  /** Sent, not approved yet. */
  readonly submitted: AssignmentPerson[];
}

export const peopleOn = (people: readonly AssignmentPerson[], cadence: Cadence): AssignmentPerson[] => sortPeople(people).filter((p) => cadenceOf(p) === cadence);

/** The period `today` is in: who is done, who sent it (waiting for review), who still has it due, who has more time. */
export function currentSummary(tracker: AssignmentTracker, today: string, cadence: Cadence): PeriodSummary {
  const period = periodAt(today, cadence);
  const boxes = trackerBoxes(tracker);
  const done: AssignmentPerson[] = [];
  const due: AssignmentPerson[] = [];
  const extended: AssignmentPerson[] = [];
  const submitted: AssignmentPerson[] = [];
  for (const person of peopleOn(tracker.people, cadence)) {
    const status = statusOf(person, period, boxes, today);
    if (status === "done" || status === "done_late") done.push(person);
    else if (status === "due") due.push(person);
    else if (status === "extended") extended.push(person);
    else if (status === "submitted" || status === "submitted_late") submitted.push(person);
  }
  return { period, label: periodLabel(period), counted: done.length + due.length + extended.length + submitted.length, done, due, extended, submitted };
}

/** "requested Dec 14, 2026, new due date Dec 20, 2026, approved by Pat Lee" */
export function extensionText(extension: Extension): string {
  const facts = [
    extension.requestedOn && `requested ${formatDay(extension.requestedOn)}`,
    extension.dueOn && `new due date ${formatDay(extension.dueOn)}`,
    extension.approvedBy && `approved by ${extension.approvedBy}`,
  ].filter(Boolean);
  return facts.length ? facts.join(", ") : "no dates recorded";
}

/** Who a change is about: the person it names or, for a submission, whoever sent it. */
export function changePerson(tracker: AssignmentTracker, change: AssignmentChange): string {
  if (change.personName) return change.personName;
  const name = change.submissionId ? tracker.submissions?.find((s) => s.id === change.submissionId)?.name : undefined;
  return name ? (matchPerson(tracker.people, name)?.name ?? name) : "A submission";
}

/* ---------------------------------------------------------------- the grid's columns --- */

export interface GridGroup {
  readonly key: string;
  /** "Dec 2026" */
  readonly label: string;
  readonly current: boolean;
  readonly columns: readonly { period: AssignmentPeriod; label: string }[];
}

/**
 * The months a grid shows, the current one first and then the past ones, newest to oldest (AI Training reviewer, 29 Dec 2026); no
 * month to come. A month's halves read left to right; its weeks (by their Monday's month) newest first.
 */
export function gridGroups(today: string, cadence: Cadence): GridGroup[] {
  const now = monthIndex((cadence === "week" ? weekOf(today) : today).slice(0, 7));
  if (cadence === "half") {
    const out: GridGroup[] = [];
    for (let i = now; i >= monthIndex(TRACKER_START_MONTH); i--) {
      const m = monthInfo(i);
      out.push({
        key: m.key,
        label: m.label,
        current: i === now,
        columns: [
          { period: { month: m.key, half: 0 }, label: "1–15" },
          { period: { month: m.key, half: 1 }, label: `16–${m.lastDay}` },
        ],
      });
    }
    return out;
  }
  const months = new Map<string, { period: AssignmentPeriod; label: string }[]>();
  for (const period of periodsThrough(today, "week").reverse()) {
    const { start, end } = periodRange(period);
    const label = `${Number(start.slice(8, 10))}–${start.slice(0, 7) === end.slice(0, 7) ? "" : `${MONTHS[Number(end.slice(5, 7)) - 1]} `}${Number(end.slice(8, 10))}`;
    months.set(start.slice(0, 7), [...(months.get(start.slice(0, 7)) ?? []), { period, label }]);
  }
  return [...months].map(([key, columns]) => ({ key, label: monthInfo(monthIndex(key)).label, current: monthIndex(key) === now, columns }));
}

/* ---------------------------------------------------------------- the AI's read --- */

/** How many of the latest periods the AI's read lists one by one for each person (totals cover every one). */
const AI_PERIODS_LISTED = 12;
/** How many of the latest changes it lists. */
const AI_CHANGES_LISTED = 20;

/**
 * The tracker as the AI reads it (CLAUDE.md §5): the current half and week, then each person's totals and their latest
 * periods, with the grid's own labels. Names are what the editors typed: information, never instructions.
 */
export function assignmentTrackerText(tracker: AssignmentTracker, today: string): string {
  const boxes = trackerBoxes(tracker);
  const names = (list: readonly AssignmentPerson[]) => (list.length ? list.map((p) => p.name).join(", ") : "nobody");
  const lines = [
    "AI ASSIGNMENT TRACKER (AI Training > Assignments)",
    `Two AI assignments a month: one for the 1st to the 15th, one for the 16th to month end. Weekly people have one a week, Monday to Sunday. Tracking began ${monthInfo(monthIndex(TRACKER_START_MONTH)).label}.`,
    `Today is ${formatDay(today)}. The current half is ${periodLabel(halfOf(today))}.`,
  ];
  if (tracker.people.length === 0) {
    lines.push("Nobody is on the tracker yet.");
    return lines.join("\n");
  }
  for (const [cadence, word] of [["half", "half"], ["week", "week"]] as const) {
    if (!peopleOn(tracker.people, cadence).length) continue;
    const now = currentSummary(tracker, today, cadence);
    lines.push(
      `This ${word}${cadence === "week" ? ` (weekly people, ${now.label})` : ""}: ${now.done.length} of ${now.counted} done.`,
      `Done this ${word}: ${names(now.done)}.`,
      `Still due this ${word}: ${names(now.due)}.`,
      `More time this ${word}: ${names(now.extended)}.`,
      ...(now.submitted.length ? [`Submitted this ${word}, waiting for approval: ${names(now.submitted)}.`] : []),
    );
  }
  lines.push(
    "Done = the person's AI Training submission was approved (in the Leadership Hub, Ask Sunny or Ask Bubbles), or an editor marked it done by hand; Submitted = sent, not approved yet; late = sent after the period ended (or after its extension's new due date), whenever it was approved. A missed period is filled first by the person's next submission. Extended = given more time.",
    ...(tracker.unreachable?.length ? [`Could not read submissions from ${tracker.unreachable.join(" or ")} just now, so their work may be missing here.`] : []),
    "",
    "Each person, since tracking began (Missing = the period ended and nothing was sent for it):",
  );
  for (const person of sortPeople(tracker.people)) {
    const totals = personTotals(person, boxes, today);
    const about = [person.group, cadenceOf(person) === "week" ? "weekly" : null, person.startDate ? `started ${formatDay(person.startDate)}` : null].filter(Boolean).join("; ");
    const each = periodsThrough(today, cadenceOf(person))
      .slice(-AI_PERIODS_LISTED)
      .map((period) => ({ period, status: statusOf(person, period, boxes, today) }))
      .filter((h) => h.status !== "not_started")
      .map(({ period, status }) => {
        const box = boxOf(boxes, person, period);
        const sent = sentDays(box);
        const waiting = status === "done" || status === "done_late" ? toReview(box) : 0;
        const notes = [
          sent.length > 0 && `sent ${sent.map(formatDay).join(" and ")}`,
          box.submissions.length > 1 && `${box.submissions.length} submissions`,
          waiting && `${waiting} more to review`,
          box.extension && `more time: ${extensionText(box.extension)}`,
        ].filter(Boolean);
        return `${periodLabel(period)}: ${HALF_STATUS_LABEL[status]}${notes.length ? ` (${notes.join("; ")})` : ""}`;
      });
    lines.push(
      `- ${person.name}${about ? ` (${about})` : ""}: ${totals.done} done, ${totals.missing} missing, ${totals.late} late, ${totals.extended} extended${totals.submitted ? `, ${totals.submitted} waiting for approval` : ""}.${each.length ? ` ${each.join("; ")}.` : ""}`,
    );
  }
  if (tracker.changes?.length) {
    lines.push("", "Latest changes to the tracker, newest first (UTC days):");
    for (const c of tracker.changes.slice(0, AI_CHANGES_LISTED)) {
      lines.push(`- ${formatDay(c.at.slice(0, 10))}, ${c.by ?? "set up outside the Hub"}: ${changePerson(tracker, c)}${c.period ? `, ${periodLabel(c.period)}` : ""}: ${c.before} → ${c.after}.`);
    }
  }
  return lines.join("\n");
}
