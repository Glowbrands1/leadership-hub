import type { Issue, Measurable, PastMeeting, Rock, Todo } from "../types";

export const AGENDA = [
  { id: "segue", label: "Segue", minutes: 5 },
  { id: "scorecard", label: "Scorecard", minutes: 5 },
  { id: "rocks", label: "Rock review", minutes: 5 },
  { id: "headlines", label: "Headlines", minutes: 5 },
  { id: "todos", label: "To-do list", minutes: 5 },
  { id: "ids", label: "IDS", minutes: 60 },
  { id: "conclude", label: "Conclude", minutes: 5 },
] as const;

export const AGENDA_TOTAL_MIN = AGENDA.reduce((sum, a) => sum + a.minutes, 0);

/** Home page "Next L10" preview groups the agenda the way the design does. */
export const NEXT_L10_PREVIEW = [
  { label: "Scorecard", minutes: 5 },
  { label: "Rock review", minutes: 5 },
  { label: "Headlines + to-dos", minutes: 10 },
  { label: "IDS", minutes: 60 },
];

export const MEASURABLES: Measurable[] = [
  { id: "m-1", name: "STC Revenue Comps", owner: "Madeline Patterson", goal: 7, goalText: "≥ 7%", direction: "atLeast", unit: "percent", weeks: [2.66, 3, -1.53, -2.96, -3.34, -4.76, -4.31, -2.45, -1.05, 1.32, 1.73, 7.05, 6.3, 5.87] },
  { id: "m-2", name: "STC Total Tans % Change", owner: "Madeline Patterson", goal: 3, goalText: "≥ 3%", direction: "atLeast", unit: "percent", weeks: [4.3, 6.2, -2.3, 4, 5.3, 4.3, -0.6, -1.7, 2.7, 7.5, 8.4, 8.7, 6.8, 5.2] },
  { id: "m-3", name: "STC EFT Club Close NEW % vs LY", owner: "Madeline Patterson", goal: 5, goalText: "≥ 5%", direction: "atLeast", unit: "percent", weeks: [1, 1.7, 1.3, -1.2, -1.9, -1.3, 6.7, 7, 4.5, 4.2, 4.5, 2.7, 3.4, 3.4] },
  { id: "m-4", name: "STC Per Tan Average for JB", owner: "Madeline Patterson", goal: 14, goalText: "> $14", direction: "atLeast", unit: "currency", weeks: [19.46, 19.24, 18.15, 16.8, 16.3, 16.36, 17.25, 17.12, 15.95, 15.13, 15.07, 17.73, 16.92, 16.23] },
  { id: "m-5", name: "STC Unique Spa Tanner % of Total Unique", owner: "Madeline Patterson", goal: 15, goalText: "≥ 15%", direction: "atLeast", unit: "percent", weeks: [13.5, 13, 10.3, 11.2, 11.1, 11.2, 9.5, 10.7, 12.5, 13.5, 13.6, 10.6, 11.5, 11.6] },
  { id: "m-6", name: "BCS PTD Revenue Comp", owner: "Marissa Lempka", goal: 0, goalText: "≥ 0%", direction: "atLeast", unit: "percent", weeks: [20.4, -14.4, -1.4, -0.8, -6.6, 4.3, 32.9, 15.8, 6.1, 10.2, -1.6, 31.9, -29.8, -4.7] },
  { id: "m-7", name: "BCS PTD Our Region Avg Rev", owner: "Marissa Lempka", goal: 0, goalText: "> $0", direction: "atLeast", unit: "currency", weeks: [36204, 1656, 8735, 23844, 30191, 6669, 16977, 24116, 33824, 40503, 1511, 10977, 14419, 30400] },
  { id: "m-8", name: "BCS PTD Our Region AOV", owner: "Marissa Lempka", goal: 41, goalText: "> $41", direction: "atLeast", unit: "currency", weeks: [45.74, 43.1, 43.8, 43.45, 45.01, 44.25, 46.2, 44.75, 46.1, 45.15, 39.33, 42.83, 43.24, 46.96] },
  { id: "m-9", name: "BCS PTD Company AOV", owner: "Marissa Lempka", goal: 0, goalText: "≥ $0", direction: "atLeast", unit: "currency", weeks: [44.22, 41.45, 43.47, 43.24, 44.31, 40.86, 44.01, 43.14, 43.98, 43.17, 39.24, 41.49, 41.65, 44.63] },
  { id: "m-10", name: "BCS PTD Transactions Comp", owner: "Marissa Lempka", goal: 5, goalText: "≥ 5%", direction: "atLeast", unit: "percent", weeks: [9.9, -20.8, -5.6, -2.8, -9.3, -3.3, 18.9, 6.1, -2.4, 0.6, -8.6, 32.3, -26.4, -14.5] },
  { id: "m-11", name: "BCS Labor %", owner: "Marissa Lempka", goal: 18, goalText: "≈ 18%", direction: "atMost", unit: "percent", bidirectional: true, weeks: [16.6, 22.2, 20.7, 19.1, 20.7, 23.8, 19.5, 20.8, 19.9, 20, 22.7, 21.7, 20.7, 16.8] },
];

/** Week-ending dates (Sundays), oldest first. Each measurable's `weeks` lines up with this list. */
export const SCORECARD_WEEKS = [
  "2026-04-26", "2026-05-03", "2026-05-10", "2026-05-17", "2026-05-24", "2026-05-31", "2026-06-07",
  "2026-06-14", "2026-06-21", "2026-06-28", "2026-07-05", "2026-07-12", "2026-07-19", "2026-07-26",
];

/** Carried over from the Lovable L10 app starter data (rocks, to-dos, issues). Replace with the live export when available. */
export const ROCKS: Rock[] = [
  { id: "r-1", title: "Achieve 80% Management Staffing and Stabilize Market Leadership", owner: "Madeline Patterson", status: "On track" },
  { id: "r-2", title: "Bring All Stores Within the Approved Inventory Shrink Range", owner: "Madeline Patterson", status: "On track" },
  { id: "r-3", title: "Standardize Salon Core Processes and Woven Accountability", owner: "Madeline Patterson", status: "On track" },
  { id: "r-4", title: "Maintain monthly spend within 5% of budget across all 7 stores", owner: "Marissa Lempka", status: "On track" },
  { id: "r-5", title: "Maintain 70–80% store fullness through peak, including holiday production", owner: "Marissa Lempka", status: "On track" },
  { id: "r-6", title: "Have DMs plan and Execute the Seasonal Readiness Meeting by October 3, with a plan back from all 7 stores", owner: "Marissa Lempka", status: "On track" }
];

export const TODOS: Todo[] = [
  { id: "t-1", title: "Review labor % variance vs 18% target", owner: "Marissa Lempka", due: "2026-10-27", done: false },
  { id: "t-2", title: "Pull STC per-tan avg trend for review", owner: "Madeline Patterson", due: "2026-10-27", done: false },
];

export const ISSUES: Issue[] = [
  { id: "i-1", title: "STC Unique Spa Tanner % below 15% goal", owner: "Madeline Patterson" },
  { id: "i-2", title: "BCS Labor % running above 18% target", owner: "Marissa Lempka" },
  { id: "i-3", title: "BCS PTD Revenue Comp swinging widely week over week", owner: "Marissa Lempka" },
];

/** No meeting history was in the Lovable export yet. */
export const PAST_MEETINGS: PastMeeting[] = [];
