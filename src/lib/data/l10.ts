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
  { id: "m-revenue", name: "Weekly revenue", owner: "Jamie Brooks", goal: 165_000, direction: "atLeast", unit: "currency", weeks: [171_400, 168_900, 158_200, 172_650] },
  { id: "m-members", name: "New memberships", owner: "Rachel Stone", goal: 120, direction: "atLeast", unit: "count", weeks: [131, 108, 126, 124] },
  { id: "m-cancels", name: "Membership cancels", owner: "Rachel Stone", goal: 40, direction: "atMost", unit: "count", weeks: [36, 44, 38, 33] },
  { id: "m-labor", name: "Labor % of revenue", owner: "Dana Whitfield", goal: 26, direction: "atMost", unit: "percent", weeks: [25.4, 27.1, 25.9, 26.3] },
  { id: "m-reviews", name: "5-star reviews", owner: "Kelsey Morgan", goal: 25, direction: "atLeast", unit: "count", weeks: [29, 27, 31, 22] },
];

export const SCORECARD_WEEKS = ["9/28", "10/5", "10/12", "10/19"];

export const ROCKS: Rock[] = [
  { id: "r-1", title: "Open Springfield to full schedule", owner: "Andre Coleman", due: "2026-12-31", status: "On track" },
  { id: "r-2", title: "Roll out new membership tiers", owner: "Rachel Stone", due: "2026-12-31", status: "Off track" },
  { id: "r-3", title: "Complete HVAC preventive plan", owner: "Andre Coleman", due: "2026-12-15", status: "On track" },
  { id: "r-4", title: "Hire two Assistant Salon Directors", owner: "Kelsey Morgan", due: "2026-12-31", status: "At risk" },
];

export const TODOS: Todo[] = [
  { id: "t-1", title: "Send Q4 promo calendar to directors", owner: "Rachel Stone", due: "2026-10-27", done: false },
  { id: "t-2", title: "Schedule RTU 3 service", owner: "Andre Coleman", due: "2026-10-27", done: false, locationId: "overland-park" },
  { id: "t-3", title: "Review Lincoln lease renewal terms", owner: "Dana Whitfield", due: "2026-10-27", done: true, locationId: "lincoln-south" },
  { id: "t-4", title: "Post Assistant Director opening", owner: "Kelsey Morgan", due: "2026-10-27", done: false, locationId: "kc-plaza" },
];

export const ISSUES: Issue[] = [
  { id: "i-1", title: "Overland Park RTU 3 overdue for service", owner: "Andre Coleman", locationId: "overland-park", detail: "Unit last serviced in March. Vendor availability is tight before winter." },
  { id: "i-2", title: "Membership cancels above goal two of four weeks", owner: "Rachel Stone", detail: "Exit survey points to pricing on the base tier." },
  { id: "i-3", title: "Lincoln South lease notice window approaching", owner: "Dana Whitfield", locationId: "lincoln-south", detail: "Decide renew vs. relocate before the notice date." },
  { id: "i-4", title: "Springfield staffing for evening shifts", owner: "Kelsey Morgan", locationId: "springfield" },
];

export const PAST_MEETINGS: PastMeeting[] = [
  { id: "pm-4", date: "2026-10-20", rating: 9, issuesSolved: 4, todosCompleted: 6, durationMin: 88 },
  { id: "pm-3", date: "2026-10-13", rating: 8, issuesSolved: 3, todosCompleted: 5, durationMin: 92 },
  { id: "pm-2", date: "2026-10-06", rating: 8, issuesSolved: 5, todosCompleted: 4, durationMin: 90 },
  { id: "pm-1", date: "2026-09-29", rating: 7, issuesSolved: 2, todosCompleted: 5, durationMin: 95 },
];
