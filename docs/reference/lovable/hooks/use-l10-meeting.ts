import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { insertRecap, listRecaps, loadMeetingState, saveMeetingState } from "@/lib/meeting-sync";


export type AgendaKey =
  | "business-best"
  | "scorecard"
  | "rocks"
  | "headlines"
  | "todos"
  | "ids"
  | "conclude";

export type ViewKey = AgendaKey | "business-plan";

export interface AgendaSection {
  key: AgendaKey;
  title: string;
  minutes: number;
}

export const AGENDA: AgendaSection[] = [
  { key: "business-best", title: "Segue · Business Best", minutes: 5 },
  { key: "scorecard", title: "Scorecard", minutes: 5 },
  { key: "rocks", title: "Rock Review", minutes: 5 },
  { key: "headlines", title: "Customer / Employee Headlines", minutes: 5 },
  { key: "todos", title: "To-Do List", minutes: 5 },
  { key: "ids", title: "IDS · Issues", minutes: 60 },
  { key: "conclude", title: "Conclude", minutes: 5 },
];

export function agendaFor(meetingKey: string): AgendaSection[] {
  if (meetingKey === "leadership")
    return AGENDA.filter((a) => a.key !== "headlines" && a.key !== "todos");
  return AGENDA;
}

export interface Attendee {
  id: string;
  name: string;
  role: string;
  shared: boolean;
  rating: number | null;
}

export type MetricFormat = "percent" | "currency" | "number";

export interface ScorecardRow {
  id: string;
  metric: string;
  owner: string;
  admin?: string;
  goal: string;
  weeks: (number | null)[];
  higherIsBetter: boolean;
  goalValue: number;
  format: MetricFormat;
  bidirectional?: boolean;
}

export type RockStatus = "on-track" | "off-track" | "done";
export interface Milestone {
  id: string;
  text: string;
  done: boolean;
  /** YYYY-MM-DD */
  dueDate?: string;
}
export interface Rock {
  id: string;
  title: string;
  owner: string;
  status: RockStatus;
  milestones: Milestone[];
  /** YYYY-MM-DD */
  dueDate?: string;
  /** Archived rocks stay in history but are hidden from the review list. */
  archived?: boolean;
  /** For company rocks: the person accountable for driving it. */
  lead?: string;
  /** Free-form notes / context for the rock. */
  notes?: string;
}


export interface Headline {
  id: string;
  kind: "customer" | "employee";
  text: string;
  author: string;
}

export interface Todo {
  id: string;
  text: string;
  owner: string;
  due: string;
  dueDate?: string; // YYYY-MM-DD
  done: boolean;
  /** How many meetings this to-do has rolled over without being completed. */
  carryCount?: number;
  /** True once it has been dropped down to the issues list (2+ weeks old). */
  escalated?: boolean;
}

/** The Vision / Traction Organizer shared by the whole company. */
export interface VtoItem {
  id: string;
  text: string;
}

export interface CoreValue {
  id: string;
  name: string;
  desc: string;
}

export interface Vto {
  purpose: string;
  niche: string;
  tenYear: string;
  marketingStrategy: string;
  threeYear: VtoItem[];
  oneYear: VtoItem[];
  coreValues: CoreValue[];
}


export interface Issue {
  id: string;
  title: string;
  notes: string;
  /** 1, 2 or 3 — the issues picked to discuss this meeting. Undefined = unranked. */
  rank?: number;
  resolved: boolean;
  addedBy?: string;
  /** Session id of the meeting this issue was solved in. */
  resolvedSession?: string | null;
  /** Files shared with this issue (stored in the ids-files bucket). */
  files?: IssueFile[];
}

export interface IssueFile {
  path: string;
  name: string;
  size?: number;
  uploadedBy?: string;
}



/** A seat on the accountability / org chart built inside the Business Plan tab. */
export interface Seat {
  id: string;
  title: string;
  name: string;
  responsibilities: string[];
  parentId: string | null;
}

export const seedSeats: Seat[] = [
  { id: "visionary", title: "Visionary", name: "", responsibilities: ["Big relationships", "Culture", "Big problem solving"], parentId: null },
  { id: "integrator", title: "Integrator", name: "", responsibilities: ["LMA", "P&L", "Remove obstacles"], parentId: "visionary" },
  { id: "sales", title: "Sales & Marketing", name: "", responsibilities: ["Lead generation", "Revenue growth"], parentId: "integrator" },
  { id: "ops", title: "Operations", name: "", responsibilities: ["Service delivery", "Field standards"], parentId: "integrator" },
  { id: "finance", title: "Finance & Admin", name: "", responsibilities: ["Reporting", "HR & payroll"], parentId: "integrator" },
];


export interface Recap {
  id: string;
  meetingKey: string;
  date: string;
  newTodos: Todo[];
  resolvedIssues: string[];
  cascade: string;
  ratingAvg: number | null;
  attendees: number;
}

const uid = () => Math.random().toString(36).slice(2, 10);

const seedAttendees: Attendee[] = [
  { id: uid(), name: "Curt Bowen", role: "Visionary", shared: false, rating: null },
  { id: uid(), name: "Marissa Lempka", role: "Integrator", shared: false, rating: null },
  { id: uid(), name: "Madeline Patterson", role: "Operations", shared: false, rating: null },
];

export const SEED_WEEK_ENDINGS = [
  "04/26/2026", "05/03/2026", "05/10/2026", "05/17/2026", "05/24/2026",
  "05/31/2026", "06/07/2026", "06/14/2026", "06/21/2026", "06/28/2026",
  "07/05/2026", "07/12/2026", "07/19/2026", "07/26/2026",
  "08/02/2026", "08/09/2026",
];

const seedScorecard: ScorecardRow[] = [
  { id: uid(), metric: "STC Revenue Comps", owner: "Madeline Patterson", admin: "Kristi Janeway", goal: "≥ 7%", higherIsBetter: true, goalValue: 7, format: "percent",
    weeks: [2.66, 3, -1.53, -2.96, -3.34, -4.76, -4.31, -2.45, -1.05, 1.32, 1.73, 7.05, 6.3, 5.87, 6.22, null] },
  { id: uid(), metric: "STC Total Tans % Change", owner: "Madeline Patterson", admin: "Madeline Patterson", goal: "≥ 3%", higherIsBetter: true, goalValue: 3, format: "percent",
    weeks: [4.3, 6.2, -2.3, 4, 5.3, 4.3, -0.6, -1.7, 2.7, 7.5, 8.4, 8.7, 6.8, 5.2, 7.3, null] },
  { id: uid(), metric: "STC EFT Club Close NEW % vs LY", owner: "Madeline Patterson", admin: "Kristi Janeway", goal: "≥ 5%", higherIsBetter: true, goalValue: 5, format: "percent",
    weeks: [1, 1.7, 1.3, -1.2, -1.9, -1.3, 6.7, 7, 4.5, 4.2, 4.5, 2.7, 3.4, 3.4, 2.4, null] },
  { id: uid(), metric: "STC Per Tan Average for JB", owner: "Madeline Patterson", admin: "Kristi Janeway", goal: "> $14", higherIsBetter: true, goalValue: 14, format: "currency",
    weeks: [19.46, 19.24, 18.15, 16.8, 16.3, 16.36, 17.25, 17.12, 15.95, 15.13, 15.07, 17.73, 16.92, 16.23, 15.73, null] },
  { id: uid(), metric: "STC Unique Spa Tanner % of Total Unique", owner: "Madeline Patterson", admin: "Madeline Patterson", goal: "≥ 15%", higherIsBetter: true, goalValue: 15, format: "percent",
    weeks: [13.5, 13, 10.3, 11.2, 11.1, 11.2, 9.5, 10.7, 12.5, 13.5, 13.6, 10.6, 11.5, 11.6, 11.5, null] },
  { id: uid(), metric: "BCS PTD Revenue Comp", owner: "Marissa Lempka", admin: "Kelsey Gaston", goal: "≥ 0%", higherIsBetter: true, goalValue: 0, format: "percent",
    weeks: [20.4, -14.4, -1.4, -0.8, -6.6, 4.3, 32.9, 15.8, 6.1, 10.2, -1.6, 31.9, -29.8, -4.7, 47.8, null] },
  { id: uid(), metric: "BCS PTD Our Region Avg Rev", owner: "Marissa Lempka", admin: "Kelsey Gaston", goal: "> $0", higherIsBetter: true, goalValue: 0, format: "currency",
    weeks: [36204, 1656, 8735, 23844, 30191, 6669, 16977, 24116, 33824, 40503, 1511, 10977, 14419, 30400, 6517, null] },
  { id: uid(), metric: "BCS PTD Our Region AOV", owner: "Marissa Lempka", admin: "Amber Needham", goal: "> $41", higherIsBetter: true, goalValue: 41, format: "currency",
    weeks: [45.74, 43.1, 43.8, 43.45, 45.01, 44.25, 46.2, 44.75, 46.1, 45.15, 39.33, 42.83, 43.24, 46.96, 43.87, null] },
  { id: uid(), metric: "BCS PTD Company AOV", owner: "Marissa Lempka", admin: "Curt Bowen", goal: "≥ $0", higherIsBetter: true, goalValue: 0, format: "currency",
    weeks: [44.22, 41.45, 43.47, 43.24, 44.31, 40.86, 44.01, 43.14, 43.98, 43.17, 39.24, 41.49, 41.65, 44.63, 43.27, null] },
  { id: uid(), metric: "BCS PTD Transactions Comp", owner: "Marissa Lempka", admin: "Marissa Lempka", goal: "≥ 5%", higherIsBetter: true, goalValue: 5, format: "percent",
    weeks: [9.9, -20.8, -5.6, -2.8, -9.3, -3.3, 18.9, 6.1, -2.4, 0.6, -8.6, 32.3, -26.4, -14.5, 42.5, null] },
  { id: uid(), metric: "BCS Labor %", owner: "Marissa Lempka", admin: "Marissa Lempka", goal: "≈ 18%", higherIsBetter: false, goalValue: 18, format: "percent", bidirectional: true,
    weeks: [16.6, 22.2, 20.7, 19.1, 20.7, 23.8, 19.5, 20.8, 19.9, 20, 22.7, 21.7, 20.7, 16.8, 15.4, null] },
];


const seedRocks: Rock[] = [
  { id: uid(), title: "Achieve 80% Management Staffing and Stabilize Market Leadership", owner: "Madeline Patterson", status: "on-track", milestones: [] },
  { id: uid(), title: "Bring All Stores Within the Approved Inventory Shrink Range", owner: "Madeline Patterson", status: "on-track", milestones: [] },
  { id: uid(), title: "Standardize Salon Core Processes and Woven Accountability", owner: "Madeline Patterson", status: "on-track", milestones: [] },
  { id: uid(), title: "Maintain monthly spend within 5% of budget across all 7 stores", owner: "Marissa Lempka", status: "on-track", milestones: [] },
  { id: uid(), title: "Maintain 70–80% store fullness through peak, including holiday production", owner: "Marissa Lempka", status: "on-track", milestones: [] },
  { id: uid(), title: "Have DMs plan and Execute the Seasonal Readiness Meeting by October 3, with a plan back from all 7 stores", owner: "Marissa Lempka", status: "on-track", milestones: [] },
];


const seedHeadlines: Headline[] = [
  { id: uid(), kind: "customer", text: "Strong region rebound reported this week.", author: "Marissa Lempka" },
  { id: uid(), kind: "employee", text: "Two new hires started at STC locations.", author: "Madeline Patterson" },
];

// Yesterday for an intentionally-overdue seed
const y = new Date(); y.setDate(y.getDate() - 1);
const yesterdayISO = y.toISOString().slice(0, 10);

const seedTodos: Todo[] = [
  { id: uid(), text: "Review labor % variance vs 18% target", owner: "Marissa Lempka", due: "Yesterday", dueDate: yesterdayISO, done: false },
  { id: uid(), text: "Pull STC per-tan avg trend for review", owner: "Madeline Patterson", due: "Thu", done: false },
];

const seedIssues: Issue[] = [
  { id: uid(), title: "STC Unique Spa Tanner % below 15% goal", notes: "", resolved: false },
  { id: uid(), title: "BCS Labor % running above 18% target", notes: "", resolved: false },
  { id: uid(), title: "BCS PTD Revenue Comp swinging widely week over week", notes: "", resolved: false },

];

const seedWeekCount = 14;

const seedVto: Vto = {
  purpose: "Help mid-market operators run a healthier business, one week at a time.",
  niche: "Operations-heavy services companies, $10M–$100M revenue.",
  tenYear: "$250M annual revenue, 40% EBITDA.",
  marketingStrategy: "Target market: multi-unit operators. Proven process, guarantee, and three uniques.",
  threeYear: [
    { id: "ty1", text: "$75M annual revenue" },
    { id: "ty2", text: "Nationwide service footprint" },
    { id: "ty3", text: "Best-in-class NPS (≥ 60)" },
    { id: "ty4", text: "Unified customer platform" },
  ],
  oneYear: [
    { id: "oy1", text: "Grow revenue 20% YoY" },
    { id: "oy2", text: "Ship customer portal v2" },
    { id: "oy3", text: "Close Series B extension" },
    { id: "oy4", text: "Migrate CRM to unified platform" },
  ],
  coreValues: [
    { id: "cv1", name: "Do the Right Thing", desc: "Integrity in every decision, especially when no one is watching." },
    { id: "cv2", name: "Own the Outcome", desc: "Take responsibility end-to-end. No hand-offs, no excuses." },
    { id: "cv3", name: "Better Every Week", desc: "Small, compounding improvements over big, occasional heroics." },
    { id: "cv4", name: "Serve the Customer", desc: "Their success is the scoreboard." },
  ],
};


const cascadeSeed = "Key decisions and updates to share with the rest of the org.";

/** Shared meeting clock. Elapsed time is derived from a single start timestamp. */
export interface TimerState {
  /** Epoch ms the clock last started running, or null when paused/stopped. */
  startedAt: number | null;
  /** Milliseconds banked from previous running stretches. */
  accum: number;
  running: boolean;
  started: boolean;
  /** Set when any attendee ends the meeting — everyone is routed out. */
  ended?: boolean;
  /** Identifies this meeting session so only one recap is ever saved for it. */
  sessionId?: string | null;
  /** Whoever started the meeting — they drive the agenda for everyone. */
  leader?: string | null;
  /** Section the leader is on; followers' screens track it. */
  leaderView?: ViewKey | null;
}

const emptyTimer = (): TimerState => ({ startedAt: null, accum: 0, running: false, started: false, ended: false, sessionId: null, leader: null, leaderView: null });

const emptyElapsed = (): Record<AgendaKey, number> => ({
  "business-best": 0, scorecard: 0, rocks: 0, headlines: 0, todos: 0, ids: 0, conclude: 0,
});
const emptyExtras = (): Record<AgendaKey, number> => ({
  "business-best": 0, scorecard: 0, rocks: 0, headlines: 0, todos: 0, ids: 0, conclude: 0,
});


export function useL10Meeting(meetingKey: string, currentUser?: string | null) {
  const [view, setViewLocal] = useState<ViewKey>("business-best");
  const [attendees, setAttendees] = useState<Attendee[]>(seedAttendees);
  const [scorecard, setScorecard] = useState<ScorecardRow[]>(seedScorecard);
  const [weekCount, setWeekCount] = useState<number>(seedWeekCount);
  const [weekEndings, setWeekEndings] = useState<string[]>(SEED_WEEK_ENDINGS);
  const [rocks, setRocks] = useState<Rock[]>(seedRocks);
  const [headlines, setHeadlines] = useState<Headline[]>(seedHeadlines);
  const [todos, setTodos] = useState<Todo[]>(seedTodos);
  const [issues, setIssues] = useState<Issue[]>(seedIssues);
  const [seats, setSeats] = useState<Seat[]>(seedSeats);
  const [vto, setVto] = useState<Vto>(seedVto);
  const [recaps, setRecaps] = useState<Recap[]>([]);
  const [cascade, setCascade] = useState<string>(
    "Key decisions and updates to share with the rest of the org.",
  );
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [extras, setExtras] = useState<Record<AgendaKey, number>>(emptyExtras);
  const advancedRef = useRef<Record<AgendaKey, boolean>>({
    "business-best": false, scorecard: false, rocks: false, headlines: false, todos: false, ids: false, conclude: false,
  });
  const [advanceNotice, setAdvanceNotice] = useState<{ from: AgendaKey; to: AgendaKey; at: number } | null>(null);
  const [synced, setSynced] = useState(false);
  const [saving, setSaving] = useState(false);
  const clientIdRef = useRef(uid());
  /** Serialized copy of the last document we loaded from / wrote to the cloud. */
  const lastDocRef = useRef<string | null>(null);
  /** True while a local edit is typed/queued but not yet written to the cloud. */
  const pendingRef = useRef(false);

  // Shared meeting timer — a single start timestamp lives in the shared doc.
  const [timer, setTimer] = useState<TimerState>(emptyTimer);

  const leader = timer.leader ?? null;
  const isLeader = !!leader && !!currentUser && leader === currentUser;

  /**
   * Changing sections. When the leader navigates, the section is written to
   * the shared document so every attendee's screen follows along.
   */
  const setView = useCallback((v: ViewKey) => {
    setViewLocal(v);
    setTimer((t) =>
      t.leader && t.leader === currentUser && t.started && !t.ended
        ? { ...t, leaderView: v }
        : t,
    );
  }, [currentUser]);

  // Followers track the leader's section.
  useEffect(() => {
    if (isLeader) return;
    const lv = timer.leaderView;
    if (!lv || !timer.started || timer.ended) return;
    setViewLocal((cur) => (cur === lv ? cur : lv));
  }, [isLeader, timer.leaderView, timer.started, timer.ended]);


  // ---- Shared cloud persistence -------------------------------------------
  const applyDoc = useCallback((doc: Record<string, unknown> | null) => {
    if (!doc) return;
    // Never overwrite in-flight local edits (e.g. someone typing the cascading
    // message) with a snapshot that predates our own pending save.
    if (pendingRef.current) {
      const t = (doc as { timer?: TimerState }).timer;
      if (t?.ended) setTimer(t);
      return;
    }
    const d = doc as Partial<{
      attendees: Attendee[]; scorecard: ScorecardRow[]; weekCount: number; weekEndings: string[];
      rocks: Rock[]; headlines: Headline[]; todos: Todo[]; issues: Issue[]; seats: Seat[]; cascade: string; vto: Vto;
      timer: TimerState;
    }>;
    if (d.attendees) setAttendees(d.attendees);
    if (d.scorecard) setScorecard(d.scorecard);
    if (typeof d.weekCount === "number") setWeekCount(d.weekCount);
    if (d.weekEndings) setWeekEndings(d.weekEndings);
    if (d.rocks) setRocks(d.rocks);
    if (d.headlines) setHeadlines(d.headlines);
    if (d.todos) setTodos(d.todos);
    if (d.issues) setIssues(d.issues);
    if (d.seats) setSeats(d.seats);
    if (d.vto) setVto({ ...seedVto, ...d.vto });
    if (typeof d.cascade === "string") setCascade(d.cascade);
    setTimer(d.timer ?? emptyTimer());
    // Remember exactly what the cloud holds so applying it never triggers a
    // save that would clobber another participant's newer edit.
    lastDocRef.current = JSON.stringify({
      attendees: d.attendees ?? seedAttendees,
      scorecard: d.scorecard ?? seedScorecard,
      weekCount: typeof d.weekCount === "number" ? d.weekCount : seedWeekCount,
      weekEndings: d.weekEndings ?? SEED_WEEK_ENDINGS,
      rocks: d.rocks ?? seedRocks,
      headlines: d.headlines ?? seedHeadlines,
      todos: d.todos ?? seedTodos,
      issues: d.issues ?? seedIssues,
      seats: d.seats ?? seedSeats,
      vto: d.vto ? { ...seedVto, ...d.vto } : seedVto,
      cascade: typeof d.cascade === "string" ? d.cascade : cascadeSeed,
      timer: d.timer ?? emptyTimer(),
    });
  }, []);


  const refreshRecaps = useCallback(async () => {
    try {
      const rows = await listRecaps(meetingKey);
      setRecaps(
        rows.map((r) => ({
          id: r.id,
          meetingKey: r.meeting_key,
          date: r.held_at,
          newTodos: (r.open_todos ?? []) as unknown as Todo[],
          resolvedIssues: (r.resolved_issues ?? []) as unknown as string[],
          cascade: r.cascade ?? "",
          ratingAvg: r.rating_avg,
          attendees: r.attendee_count,
        })),
      );
    } catch { /* offline / not signed in */ }
  }, [meetingKey]);

  useEffect(() => {
    let active = true;
    setSynced(false);
    (async () => {
      try {
        const doc = await loadMeetingState(meetingKey);
        if (!active) return;
        applyDoc(doc);
      } catch { /* fall back to seed data */ }
      if (active) setSynced(true);
      refreshRecaps();
    })();
    return () => { active = false; };
  }, [meetingKey, applyDoc, refreshRecaps]);

  // Live updates from other attendees
  useEffect(() => {
    const pull = async () => {
      try {
        applyDoc(await loadMeetingState(meetingKey));
      } catch { /* transient — the next change will pull again */ }
    };
    const channel = supabase
      // Unique topic per client so two tabs never share (and drop) a channel.
      .channel(`meeting_state:${meetingKey}:${clientIdRef.current}`)
      .on(
        // No server-side filter: filtered postgres_changes subscriptions are
        // unreliable here, so we match the meeting key in the callback.
        "postgres_changes",
        { event: "*", schema: "public", table: "meeting_state" },
        (payload) => {
          const row = payload.new as {
            meeting_key?: string; data?: Record<string, unknown>; updated_by?: string | null;
          };
          if (row?.meeting_key !== meetingKey) return;
          if (row.updated_by === clientIdRef.current) return; // our own write
          if (row.data) applyDoc(row.data);
          else void pull();
        },
      )
      .subscribe((status) => {
        // Re-sync after (re)connecting so nothing is missed while offline.
        if (status === "SUBSCRIBED") void pull();
      });

    // Safety net: realtime channels can go quiet (sleeping tab, dropped
    // socket), so poll the shared document as well. Cheap single-row read.
    const poll = setInterval(() => void pull(), 4000);

    // Also pull when the tab regains focus.
    const onFocus = () => void pull();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(poll);
      window.removeEventListener("focus", onFocus);
      supabase.removeChannel(channel);
    };
  }, [meetingKey, applyDoc]);



  // Debounced save of the shared document. Only writes when the local doc
  // actually differs from what the cloud last gave us, so applying a remote
  // update never bounces back and clobbers someone else's newer edit.
  useEffect(() => {
    if (!synced) return;
    const doc = { attendees, scorecard, weekCount, weekEndings, rocks, headlines, todos, issues, seats, vto, cascade, timer };
    const serialized = JSON.stringify(doc);
    if (serialized === lastDocRef.current) return;
    pendingRef.current = true;
    const t = setTimeout(() => {
      setSaving(true);
      lastDocRef.current = serialized;
      saveMeetingState(meetingKey, doc, clientIdRef.current)
        .catch(() => { lastDocRef.current = null; /* retry on next change */ })
        .finally(() => {
          pendingRef.current = false;
          setSaving(false);
        });
    }, 300);
    return () => clearTimeout(t);
  }, [synced, meetingKey, attendees, scorecard, weekCount, weekEndings, rocks, headlines, todos, issues, seats, vto, cascade, timer]);



  const addScorecardWeek = useCallback(() => {
    setWeekCount((n) => n + 1);
    setScorecard((rows) => rows.map((r) => ({ ...r, weeks: [...r.weeks, null] })));
    setWeekEndings((eds) => {
      const last = eds[eds.length - 1];
      if (!last) return [...eds, ""];
      const [mm, dd, yyyy] = last.split("/").map(Number);
      const d = new Date(yyyy, mm - 1, dd);
      d.setDate(d.getDate() + 7);
      const nm = String(d.getMonth() + 1).padStart(2, "0");
      const nd = String(d.getDate()).padStart(2, "0");
      return [...eds, `${nm}/${nd}/${d.getFullYear()}`];
    });
  }, []);

  const updateScorecardCell = useCallback((rowId: string, weekIdx: number, value: number | null) => {
    setScorecard((rows) =>
      rows.map((r) =>
        r.id === rowId
          ? { ...r, weeks: r.weeks.map((v, i) => (i === weekIdx ? value : v)) }
          : r,
      ),
    );
  }, []);

  // Meeting-level timer — one shared clock for everyone in the meeting.
  const [now, setNow] = useState(() => Date.now());
  const started = timer.started;
  const running = timer.running;
  const elapsed = Math.max(
    0,
    Math.floor((timer.accum + (timer.running && timer.startedAt ? now - timer.startedAt : 0)) / 1000),
  );

  useEffect(() => {
    if (!timer.running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [timer.running, timer.startedAt]);

  const startMeeting = useCallback(() => {
    const now = Date.now();
    const sessionId = new Date(now).toISOString();
    // Fresh start for every new meeting: clear last meeting's ratings and
    // Business Best check-offs for everyone.
    setAttendees((a) => a.map((x) => ({ ...x, shared: false, rating: null })));

    // To-do roll-over: completed to-dos drop off the list, open ones carry
    // forward with a bumped counter. Anything that has now survived two
    // meetings drops down to the issues list, EOS-style.
    const carried = todos
      .filter((t) => !t.done)
      .map((t) => ({ ...t, carryCount: (t.carryCount ?? 0) + 1 }));
    const escalating = carried.filter((t) => (t.carryCount ?? 0) >= 2 && !t.escalated);
    const escalatingIds = new Set(escalating.map((t) => t.id));
    setTodos(carried.map((t) => (escalatingIds.has(t.id) ? { ...t, escalated: true } : t)));
    if (escalating.length) {
      setIssues((xs) => [
        ...xs,
        ...escalating.map((t) => ({
          id: uid(),
          title: `Overdue to-do: ${t.text}`,
          notes: `Owned by ${t.owner}. Open for ${t.carryCount} weeks — dropped down from the To-Do list.`,
          resolved: false,
          addedBy: t.owner,
        })),
      ]);
    }

    // Old solved issues keep their original session stamp, so they never leak
    // into this meeting's recap. Anything solved before a session existed was
    // stamped "pending" — retire it so it can't land in a later recap.
    setIssues((xs) =>
      xs.map((i) => (i.resolvedSession === "pending" ? { ...i, resolvedSession: "prior" } : i)),
    );

    setTimer({
      startedAt: now,
      accum: 0,
      running: true,
      started: true,
      ended: false,
      sessionId,
      // Whoever starts the meeting runs it — everyone else follows their agenda.
      leader: currentUser ?? null,
      leaderView: "business-best",
    });
    setViewLocal("business-best");
  }, [todos, currentUser]);


  const setRunning = useCallback((r: boolean) => {
    setTimer((t) =>
      r
        ? { ...t, started: true, running: true, startedAt: Date.now() }
        : {
            ...t,
            running: false,
            startedAt: null,
            accum: t.accum + (t.startedAt ? Date.now() - t.startedAt : 0),
          },
    );
  }, []);


  // Per-section elapsed
  const [sectionElapsed, setSectionElapsed] = useState<Record<AgendaKey, number>>(emptyElapsed);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSectionElapsed((prev) => {
        if (view === "business-plan") return prev;
        return { ...prev, [view]: prev[view] + 1 };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [view, running]);

  const agenda = useMemo(() => agendaFor(meetingKey), [meetingKey]);

  useEffect(() => {
    if (view === "business-plan") return;
    if (!agenda.some((a) => a.key === view)) setView(agenda[0].key);
  }, [agenda, view]);

  const activeSection = useMemo(
    () => agenda.find((a) => a.key === view) ?? null,
    [agenda, view],
  );

  const plannedMinutes = useCallback(
    (k: AgendaKey) => (agenda.find((a) => a.key === k)?.minutes ?? 0) + extras[k],
    [agenda, extras],
  );

  const goToIndex = useCallback((idx: number) => {
    const n = Math.max(0, Math.min(agenda.length - 1, idx));
    setView(agenda[n].key);
  }, [agenda]);

  const nextSection = useCallback(() => {
    const i = agenda.findIndex((a) => a.key === view);
    if (i < 0) { goToIndex(0); return; }
    goToIndex(i + 1);
  }, [agenda, view, goToIndex]);

  const prevSection = useCallback(() => {
    const i = agenda.findIndex((a) => a.key === view);
    if (i <= 0) return;
    goToIndex(i - 1);
  }, [agenda, view, goToIndex]);

  const extendSection = useCallback((k: AgendaKey, minutes: number) => {
    setExtras((x) => ({ ...x, [k]: x[k] + minutes }));
    advancedRef.current[k] = false; // allow another auto-advance after extension
  }, []);

  // Auto-advance when planned time (incl extras) is exceeded
  useEffect(() => {
    if (!autoAdvance || !running) return;
    if (view === "business-plan" || view === "conclude") return;
    const planned = plannedMinutes(view) * 60;
    const el = sectionElapsed[view];
    if (planned > 0 && el >= planned && !advancedRef.current[view]) {
      advancedRef.current[view] = true;
      const from = view;
      const i = agenda.findIndex((a) => a.key === from);
      const next = agenda[i + 1];
      if (next) {
        setAdvanceNotice({ from, to: next.key, at: Date.now() });
        setView(next.key);
      }
    }
  }, [agenda, sectionElapsed, view, autoAdvance, running, plannedMinutes]);

  const reset = useCallback(() => {
    setTimer(emptyTimer());
    setSectionElapsed(emptyElapsed());
    setExtras(emptyExtras());
    advancedRef.current = {
      "business-best": false, scorecard: false, rocks: false, headlines: false, todos: false, ids: false, conclude: false,
    };
  }, []);



  const parkIssue = useCallback((title: string, addedBy?: string) => {
    const t = title.trim();
    if (!t) return;
    setIssues((xs) => [...xs, { id: uid(), title: t, notes: "", resolved: false, addedBy }]);
  }, []);

  /** Key identifying the meeting session currently in progress. */
  const sessionKey = timer.sessionId ?? "pending";

  /**
   * Wraps setIssues so an issue solved during this meeting is stamped with the
   * current session. Recaps then only list what was solved in that session.
   */
  const setIssuesTracked = useCallback<React.Dispatch<React.SetStateAction<Issue[]>>>(
    (update) => {
      setIssues((prev) => {
        const next = typeof update === "function" ? (update as (p: Issue[]) => Issue[])(prev) : update;
        const before = new Map(prev.map((i) => [i.id, i]));
        return next.map((i) => {
          const was = before.get(i.id);
          if (i.resolved && (!was || !was.resolved)) return { ...i, resolvedSession: sessionKey };
          if (!i.resolved && i.resolvedSession) return { ...i, resolvedSession: null };
          return i;
        });
      });
    },
    [sessionKey],
  );

  const endMeeting = useCallback(async (by?: string): Promise<Recap> => {
    const rated = attendees.filter((a) => a.rating != null);
    const avg = rated.length ? rated.reduce((s, a) => s + (a.rating ?? 0), 0) / rated.length : null;
    const openTodos = todos.filter((t) => !t.done);
    // Only the issues solved during THIS meeting session belong in the recap.
    const resolved = issues
      .filter((i) => i.resolved && (i.resolvedSession ?? null) === sessionKey)
      .map((i) => i.title);
    const duration = elapsed;
    const sessionId = timer.sessionId ?? new Date().toISOString();
    const recap: Recap = {
      id: uid(),
      meetingKey,
      date: new Date().toISOString(),
      newTodos: openTodos,
      resolvedIssues: resolved,
      cascade,
      ratingAvg: avg,
      attendees: attendees.length,
    };
    setRecaps((r) => [recap, ...r]);
    // Ends the meeting for everyone: the flag lives in the shared document.
    const endedTimer: TimerState = {
      ...timer,
      running: false,
      startedAt: null,
      accum: timer.accum + (timer.startedAt ? Date.now() - timer.startedAt : 0),
      ended: true,
    };
    setTimer(endedTimer);
    // Write immediately rather than waiting on the debounced save — this
    // client navigates to the "meeting over" page right away.
    const doc = {
      attendees, scorecard, weekCount, weekEndings, rocks, headlines, todos, issues, seats, vto, cascade,
      timer: endedTimer,
    };
    lastDocRef.current = JSON.stringify(doc);
    await saveMeetingState(meetingKey, doc, clientIdRef.current);
    await insertRecap({
      meeting_key: meetingKey,
      cascade,
      rating_avg: avg,
      attendee_count: attendees.length,
      open_todos: openTodos as unknown as never,
      resolved_issues: resolved as unknown as never,
      created_by: by ?? null,
      session_id: sessionId,
      attendees: attendees.map((a) => ({ name: a.name, rating: a.rating })) as unknown as never,
      duration_seconds: duration,
    });
    await refreshRecaps();
    return recap;
  }, [attendees, scorecard, weekCount, weekEndings, rocks, headlines, todos, issues, seats, vto, cascade, meetingKey, refreshRecaps, elapsed, timer, sessionKey]);

  /** Clears the "ended" flag so the team can run the meeting again. */
  const reopenMeeting = useCallback(() => {
    setTimer(emptyTimer());
    // Retire any pre-session solve stamps from the meeting that just ended.
    setIssues((xs) =>
      xs.map((i) => (i.resolvedSession === "pending" ? { ...i, resolvedSession: "prior" } : i)),
    );
  }, []);



  return {
    agenda, view, setView, activeSection,
    attendees, setAttendees,
    scorecard, setScorecard, weekCount, weekEndings, addScorecardWeek, updateScorecardCell,
    rocks, setRocks,
    headlines, setHeadlines,
    todos, setTodos,
    issues, setIssues: setIssuesTracked, parkIssue,
    seats, setSeats,
    vto, setVto,
    elapsed, running, setRunning, reset, started, startMeeting,
    sectionElapsed, plannedMinutes,
    nextSection, prevSection, extendSection,
    autoAdvance, setAutoAdvance, advanceNotice,
    cascade, setCascade,
    recaps, endMeeting, reopenMeeting, ended: !!timer.ended, synced, saving,
    leader, isLeader,
  };

}

export function fmtTime(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
