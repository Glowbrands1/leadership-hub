import { cellTone, displayName, formatDuration, formatHeld, formatValue, rockSections, shortDate, type CellTone } from "./doc";
import { childrenOf, readSeats, type Seat } from "./seats";
import type { Issue, MeetingDoc, RecapRow, Rock, ScorecardRow, Vto } from "./types";
import { glidePath, rocksByQuarter, type TrackerDoc } from "@/lib/tracker/tracker";

/**
 * The meeting report (Export PDF), one per meeting, built only from what the Hub already stores for THAT meeting: its
 * document (rocks, business plan, accountability chart, issues, scorecard) and its recaps. Nothing is invented and no
 * other meeting's data is mixed in. The company-level pages of the sample (Team Health, the quarterly tracker, the
 * 3-year glide path, annual goals, marketing by brand) belong to the Leadership report only. All but Marketing by
 * Brand come from the Quarterly Tracker once it has data (companyPageHasData); until then, and always for Marketing
 * by Brand, they print a "No data tracked in the Hub yet" placeholder (NOT_TRACKED).
 */

export const NO_DATA = "No data tracked in the Hub yet";

/** "Q4 2026" for a date (calendar quarters). */
export function quarterLabel(d: Date): string {
  return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
}

/** "11-02-2026", as the sample's title uses. */
export function reportDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}-${d.getUTCFullYear()}`;
}

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

/* ── Goals ────────────────────────────────────────────────────────────── */

export type StatusWord = "Done" | "On track" | "Off track";
export const statusWord = (s: Rock["status"]): StatusWord => (s === "done" ? "Done" : s === "off-track" ? "Off track" : "On track");

export interface RockLine {
  id: string;
  title: string;
  owner: string;
  due: string;
  milestones: string;
  status: StatusWord;
}

export interface GoalsSection {
  company: RockLine[];
  people: { name: string; initials: string; rocks: RockLine[] }[];
  /** Individual (not Company) rocks: how many are done of how many. */
  done: number;
  total: number;
}

const rockLine = (r: Rock): RockLine => {
  const ms = Array.isArray(r.milestones) ? r.milestones : [];
  return {
    id: r.id,
    title: r.title,
    owner: r.owner,
    due: r.dueDate ?? "",
    milestones: ms.length ? `${ms.filter((m) => m.done).length}/${ms.length} milestones` : "",
    status: statusWord(r.status),
  };
};

/** Company rocks, then each person's rocks (archived rocks are left out). */
export function goalsSection(rocks: Rock[]): GoalsSection {
  const sections = rockSections(rocks ?? [], [], false);
  const company = (sections.find(([o]) => o === "Company")?.[1] ?? []).map(rockLine);
  const people = sections
    .filter(([o, list]) => o !== "Company" && list.length)
    .map(([o, list]) => ({ name: o, initials: initialsOf(o), rocks: list.map(rockLine) }));
  const individual = people.flatMap((p) => p.rocks);
  return { company, people, done: individual.filter((r) => r.status === "Done").length, total: individual.length };
}

/* ── Business plan ────────────────────────────────────────────────────── */

export interface PlanSection {
  coreValues: { name: string; desc: string }[];
  purpose: string;
  niche: string;
  tenYear: string;
  marketing: string;
  threeYear: string[];
  oneYear: string[];
  quarterly: RockLine[];
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const items = (v: unknown) => (Array.isArray(v) ? v.map((x) => text((x as { text?: unknown })?.text)).filter(Boolean) : []);

export function planSection(vto: Vto | undefined, rocks: Rock[]): PlanSection {
  const v = vto ?? {};
  return {
    coreValues: (Array.isArray(v.coreValues) ? v.coreValues : []).map((c) => ({ name: text(c?.name), desc: text(c?.desc) })).filter((c) => c.name || c.desc),
    purpose: text(v.purpose),
    niche: text(v.niche),
    tenYear: text(v.tenYear),
    marketing: text(v.marketingStrategy),
    threeYear: items(v.threeYear),
    oneYear: items(v.oneYear),
    quarterly: goalsSection(rocks).company,
  };
}

/* ── Accountability chart ─────────────────────────────────────────────── */

export interface SeatNode {
  id: string;
  title: string;
  name: string;
  open: boolean;
  initials: string;
  responsibilities: string[];
  children: SeatNode[];
}

/** The meeting's seats as trees (roots first). A seat whose parent is missing is shown as a root. */
export function seatTree(raw: unknown): SeatNode[] {
  const seats = readSeats(raw);
  const ids = new Set(seats.map((s) => s.id));
  const seen = new Set<string>();
  const node = (s: Seat): SeatNode => {
    seen.add(s.id);
    return {
      id: s.id,
      title: s.title,
      name: s.name,
      open: !s.name.trim(),
      initials: initialsOf(s.name),
      responsibilities: s.responsibilities,
      children: childrenOf(seats, s.id).filter((c) => !seen.has(c.id)).map(node),
    };
  };
  return seats.filter((s) => s.parentId === null || !ids.has(s.parentId)).map(node);
}

/* ── Issues ───────────────────────────────────────────────────────────── */

export interface IssuesSection {
  groups: { person: string; titles: string[] }[];
  open: number;
  /** Issues solved at the last L10 (latest recap), or null when there is no recap. */
  solvedLast: number | null;
}

export function issuesSection(issues: Issue[], recaps: Pick<RecapRow, "held_at" | "resolved_issues">[]): IssuesSection {
  const open = (issues ?? []).filter((i) => !i.resolved);
  const map = new Map<string, string[]>();
  for (const i of open) {
    const who = text(i.addedBy) ? displayName(text(i.addedBy)) : "Not assigned";
    map.set(who, [...(map.get(who) ?? []), i.title]);
  }
  const groups = [...map].map(([person, titles]) => ({ person, titles })).sort((a, b) => (a.person === "Not assigned" ? 1 : b.person === "Not assigned" ? -1 : a.person.localeCompare(b.person)));
  const latest = [...(recaps ?? [])].sort((a, b) => b.held_at.localeCompare(a.held_at))[0];
  return { groups, open: open.length, solvedLast: latest ? (latest.resolved_issues?.length ?? 0) : null };
}

/* ── Metrics (scorecard) ──────────────────────────────────────────────── */

export interface MetricCell {
  text: string;
  tone: CellTone;
}

export interface MetricsSection {
  /** Week-ending labels, oldest first (at most `weeks`). */
  weeks: string[];
  owners: { owner: string; rows: { metric: string; goal: string; cells: MetricCell[] }[] }[];
}

/** The last `count` weeks of the scorecard, one table per owner. */
export function metricsSection(doc: Pick<MeetingDoc, "scorecard" | "weekEndings">, count = 13): MetricsSection {
  const rows = Array.isArray(doc.scorecard) ? doc.scorecard : [];
  const n = Math.max(Array.isArray(doc.weekEndings) ? doc.weekEndings.length : 0, ...rows.map((r) => (Array.isArray(r.weeks) ? r.weeks.length : 0)), 0);
  const from = Math.max(0, n - count);
  const idx = Array.from({ length: n - from }, (_, i) => from + i);
  const weeks = idx.map((i) => shortDate(doc.weekEndings?.[i]) || `Wk ${i + 1}`);
  const byOwner = new Map<string, MetricsSection["owners"][number]["rows"]>();
  for (const r of rows as ScorecardRow[]) {
    const owner = text(r.owner) || "Not assigned";
    const cells = idx.map((i) => {
      const v = r.weeks?.[i] ?? null;
      return { text: formatValue(v, r.format), tone: cellTone(r, v) };
    });
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), { metric: r.metric, goal: r.goal, cells }]);
  }
  return { weeks, owners: [...byOwner].map(([owner, rs]) => ({ owner, rows: rs })) };
}

/* ── Recaps ───────────────────────────────────────────────────────────── */

export interface RecapLine {
  id: string;
  held: string;
  duration: string;
  rating: string;
  solved: number;
  openTodos: number;
  cascade: string;
  autoSaved: boolean;
}

/** This meeting's recaps, newest first (at most `count`). */
export function recapsSection(recaps: RecapRow[], count = 13): RecapLine[] {
  return [...(recaps ?? [])]
    .sort((a, b) => b.held_at.localeCompare(a.held_at))
    .slice(0, count)
    .map((r) => ({
      id: r.id,
      held: formatHeld(r.held_at),
      duration: formatDuration(r.duration_seconds),
      rating: r.rating_avg != null ? Number(r.rating_avg).toFixed(1) : "—",
      solved: r.resolved_issues?.length ?? 0,
      openTodos: r.open_todos?.length ?? 0,
      cascade: text(r.cascade),
      autoSaved: !!r.auto_saved,
    }));
}

/* ── Sections and contents ────────────────────────────────────────────── */

/** Parts of the sample report the Hub does not track, each printed as a placeholder. */
export const NOT_TRACKED = [
  { id: "team-health", title: "Team Health", what: "pulse scores, competencies, pulse history, lowest-scoring behaviours, notes for the facilitator" },
  { id: "quarterly-tracker", title: "Quarterly Tracker", what: "rock completion by quarter, measurables by quarter (targets, actuals, pace)" },
  { id: "three-year-glide", title: "3-Year Glide Path", what: "waypoints vs latest, “what does it look like?” status ratings, people and seats tied to each goal" },
  { id: "annual-goals", title: "Annual Goals & Measurables", what: "annual goal statuses and notes, 1-year measurables (target, quarter actual, % of goal)" },
  { id: "marketing-by-brand", title: "Marketing by Brand", what: "target market, differentiators, proven process and guarantee per brand" },
] as const;

/** Sections every meeting's report has: all of these are stored per meeting. */
export const MEETING_SECTIONS = [
  { id: "goals", title: "Goals" },
  { id: "business-plan", title: "Business Plan" },
  { id: "org-chart", title: "Organizational Chart" },
  { id: "issues", title: "Issues" },
  { id: "metrics", title: "Metrics" },
  { id: "recaps", title: "Meeting Recaps" },
] as const;

/** The company-level placeholders print only in the Leadership report. */
export const hasCompanyPages = (key: string) => key === "leadership";

/**
 * Whether a company page has anything to print from the Quarterly Tracker (and, for rock completion, the Leadership
 * meeting's rocks). Without data the page keeps its "No data tracked in the Hub yet" placeholder.
 */
export function companyPageHasData(id: (typeof NOT_TRACKED)[number]["id"], tracker: TrackerDoc, rocks: Rock[]): boolean {
  const live = tracker.measurables.filter((m) => !m.archived && m.name.trim());
  switch (id) {
    case "quarterly-tracker":
      return live.length > 0 || rocksByQuarter(rocks, tracker.rockStandardPct).length > 0;
    case "three-year-glide":
      return live.some((m) => glidePath(m) !== null);
    case "team-health":
      return tracker.pulses.length > 0;
    case "annual-goals":
      return live.some((m) => m.annualTarget !== null);
    default:
      return false;
  }
}

/** The report's sections in order for one meeting. */
export function reportSections(key: string): { id: string; title: string }[] {
  return [...MEETING_SECTIONS, ...(hasCompanyPages(key) ? NOT_TRACKED.map((t) => ({ id: t.id, title: t.title })) : [])];
}

/**
 * Table of contents in section order. No page numbers: a section can run over several printed pages (one per
 * scorecard owner, long rock lists), and the browser's print cannot look up which page a section lands on, so a
 * printed number would be a guess. Every printed page shows its own number at the bottom right.
 */
export const contents = (key: string) => reportSections(key).map((s, i) => ({ ...s, n: i + 1 }));
