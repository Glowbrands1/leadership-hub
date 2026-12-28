/**
 * Lovable's per-meeting configuration (lib/access.ts), carried over as it was:
 * who belongs to which meeting, who leads it, and the agenda. People are listed
 * by first name, as Lovable did; FULL_NAMES gives the name shown on the page
 * (exactly as Lovable had them, including the ones that are still a first name).
 */
import type { LocationMode } from "./bloom";

export type MeetingKey = "leadership" | "stc-dm" | "bcs-dm" | "bcs-gm" | "maintenance" | StcSdKey | "hr" | "crunch" | "ai-simply-done";

/**
 * The three STC SD L10s, one meeting space per district (the owner, 17 Nov 2026: "Ask Sunny will need three separate
 * district meeting spaces ... Each district needs its own attendees, scorecard, to-dos, IDS list, and meeting history").
 * Keys are letters only (the database's key rule); MEMBERS and MEETING_LEADER say whose district each is.
 */
export type StcSdKey = "stc-sd-one" | "stc-sd-two" | "stc-sd-three";
export const STC_SD_KEYS: readonly StcSdKey[] = ["stc-sd-one", "stc-sd-two", "stc-sd-three"];

export const MEETING_KEYS: readonly MeetingKey[] = ["leadership", "ai-simply-done", "stc-dm", "bcs-dm", "bcs-gm", "maintenance", ...STC_SD_KEYS, "hr", "crunch"];

export function isMeetingKey(value: string): value is MeetingKey {
  return (MEETING_KEYS as readonly string[]).includes(value);
}

/** The meetings page order: AI Simply Done right below Leadership (Pau, 22 Dec 2026), then Lovable's (STC DM, BCS DM, BCS GM, Maintenance). The database lists meetings alphabetically; anything unknown goes last. */
export function orderMeetings<T extends { key: string }>(meetings: T[]): T[] {
  const rank = (k: string) => {
    const i = (MEETING_KEYS as readonly string[]).indexOf(k);
    return i < 0 ? MEETING_KEYS.length : i;
  };
  return [...meetings].sort((a, b) => rank(a.key) - rank(b.key));
}

/** What each meeting card says. Public text only (no meeting data), so a card can be shown locked to someone who cannot open the meeting. */
export const MEETING_CATALOG: Record<MeetingKey, { name: string; team: string; cadence: string; description: string }> = {
  leadership: { name: "Leadership L10", team: "Executive Team", cadence: "Mondays · 90 min", description: "Vision, scorecard, rocks, and top-priority issues for the leadership team." },
  "stc-dm": { name: "STC DM L10", team: "STC District Managers", cadence: "Mondays · 90 min", description: "STC district operations, staffing, and regional priorities." },
  "bcs-dm": { name: "BCS DM L10", team: "BCS District Managers", cadence: "Tuesdays · 90 min", description: "BCS district operations, staffing, and regional priorities." },
  "bcs-gm": { name: "BCS GM L10", team: "BCS General Managers", cadence: "Tuesdays · 60 min", description: "BCS GM-level performance, escalations, and store priorities." },
  maintenance: { name: "Maintenance L10", team: "Maintenance Crew", cadence: "Wednesdays · 60 min", description: "Preventive maintenance, work orders, and equipment health." },
  "stc-sd-one": { name: "NE Central SD L10", team: "STC Salon Directors · NE Central district", cadence: "Weekly · 60 min", description: "Manhattan, Grand Island and Kearney." },
  "stc-sd-two": { name: "Omaha NE SD L10", team: "STC Salon Directors · Omaha NE district", cadence: "Weekly · 60 min", description: "Omaha Maple, Omaha Center, Omaha Pacific, Lincoln O Street, Lincoln 27th, Lincoln Pine Lake, Liberty and Wornall." },
  "stc-sd-three": { name: "Kansas City SD L10", team: "STC Salon Directors · Kansas City district", cadence: "Weekly · 60 min", description: "Lawrence, Overland Park, Shawnee and St. Joseph." },
  hr: { name: "JBA HR L10", team: "Human Resources", cadence: "Weekly · 32 min", description: "HR goals, to-dos and issues across the brands." },
  crunch: { name: "Crunch L10", team: "Crunch · Deerfield", cadence: "Weekly · 55 min", description: "Crunch Deerfield scorecard, headlines, to-dos and issues." },
  "ai-simply-done": { name: "AI Simply Done", team: "AI Simply Done", cadence: "Weekly · 60 min", description: "Business bests and issues for AI Simply Done." },
};

export interface PickerEntry {
  info: { key: string; name: string; team: string; cadence: string; description: string };
  locked: boolean;
}

/**
 * The meetings on the meetings page: ONLY the ones the database lists as open for this person, in Lovable's order, then
 * any unknown ones. (Until 18 Nov 2026 every other meeting was listed too, locked, under "Others", with its name and
 * attendees; the owner: "make sure not attendees cant see these meetings". Hub admins are listed every meeting by the
 * database, so they still see all.) `locked` is always false; it stays in the shape for the list component.
 */
export function pickerEntries(allowed: { key: string; name: string; team: string; cadence: string; description: string }[]): PickerEntry[] {
  return orderMeetings(allowed).map((info) => ({ info, locked: false }));
}

export const FULL_NAMES: Record<string, string> = {
  Curt: "Curt Bowen",
  Marissa: "Marissa Lempka",
  Maddie: "Madeline Patterson",
  DJ: "DJ Wade",
  Sarah: "Sarah Cotton",
  Colene: "Colene Schildt",
  Cory: "Cory Frasier",
  Paulyne: "Paulyne Camacho",
  // The Maintenance L10's attendees (Pau, 16 Dec 2026, from its Bloom Growth meeting).
  Caden: "Caden Bowen",
  Jon: "Jon Baumgartner",
  Matt: "Matt Skaggs",
  Crystal: "Crystal Robinson",
  Amber: "Amber Krueger",
  Shelley: "Shelley Harrison",
  // STC Salon Directors (Woven, 17 Nov 2026), on their district's SD L10.
  Kivryn: "Kivryn Belville",
  Sydney: "Sydney Young",
  Taylor: "Taylor Garcia",
  Machelle: "Machelle Jewett",
  Kammala: "Kammala Ruckle",
  Savana: "Savana Sonier",
  Courtnee: "Courtnee Bond",
  Kristin: "Kristin Foltz",
  Kailey: "Kailey Sejkora",
  Veronica: "Veronica Farris",
  // BCS General Managers (Woven, 17 Nov 2026), on the BCS GM L10.
  Andrea: "Andrea Roe",
  Isabelle: "Isabelle Nelson",
  Jordan: "Jordan Bolte",
  // Woven, 18 Nov 2026: the Assistant Salon Directors who run a salon with no Salon Director (Lincoln Pine Lake, Omaha
  // Maple, Omaha Center, Shawnee), on their district's SD L10.
  Kateryna: "Kateryna Wiggam",
  Erin: "Erin Nelson",
  Grace: "Grace Heusinkvelt",
  Kaitlyn: "Kaitlyn Mazzei",
  // Woven, 18 Nov 2026: the BCS General Manager missing from the GM L10 (Kearney), and the Assistant General Managers
  // who run a store with no General Manager (Grand Island, Omaha Dodge, Dawley Farms).
  Erika: "Erika Smith",
  Aliza: "Aliza Bourne",
  Ella: "Ella Johnson",
  Jessa: "Jessa McTighe",
  // Woven, 19 Nov 2026 (Madeline's attendee list for each district meeting): the Assistant Salon Directors not yet on an
  // SD L10. Brandi is Woven's Brandi Algya (the list's "Brandi young").
  Brandi: "Brandi Algya",
  Allison: "Allison Brandt",
  Kylie: "Kylie Burt",
  Aundasey: "Aundasey Wilson",
  Carly: "Carly Dolt",
};

const LEADERS = ["Curt", "Marissa", "Maddie"];

/**
 * Who each meeting's page SHOWS: the round-robin, the per-person Rocks sections and the IDS "Everyone's top three"
 * rows. Since 20261219120000 this list is also the meeting's attendee list (the owner, 27 Nov 2026: "there are already
 * attendees there"): everyone on it with an account opens the meeting and is told when its time changes, alongside the
 * meeting role's holders (meeting_stc_dm, …). The database keeps a copy, l10.meeting_members, by full name: change a
 * list here and add a migration that changes it there (meeting-members-sql.test.ts fails until both match).
 * Curt, Marissa and Maddie are shown in every meeting except the STC DM L10, which shows its three district managers
 * only (asked for by the meeting's leader, 13 Nov 2026); everyone with the meeting's role still opens it.
 */
export const MEMBERS: Record<MeetingKey, string[]> = {
  leadership: [...LEADERS],
  // 7 Dec 2026 (Pau): NE Central's DM is no longer with the company and is off every list.
  "stc-dm": ["Sarah", "Shelley"],
  "bcs-dm": [...LEADERS, "Colene", "DJ", "Amber", "Crystal"],
  // The BCS General Managers in Woven (17 Nov 2026), with the leaders.
  // 18 Nov 2026 (the owner: "make sure they can all rate the meeting ... in the drop down"): every store's GM in Woven,
  // the AGM where a store has no GM, and the BCS leaders who attend the GM meeting in Bloom Growth (meeting 82548) and
  // own its open issues (Crystal, Amber), so each is in the ratings and the owner drop-downs.
  "bcs-gm": [...LEADERS, "Colene", "DJ", "Amber", "Crystal", "Andrea", "Isabelle", "Erika", "Jordan", "Aliza", "Ella", "Jessa"],
  // 16 Dec 2026 (Pau): the Maintenance L10's own attendees, as in its Bloom Growth meeting. Madeline does not attend it.
  maintenance: ["Cory", "Jon", "Caden", "Curt", "Marissa", "Matt"],
  // Each district's DM hosts its SD L10 with the district's Salon Directors (Woven, 17 Nov 2026), by their primary salon:
  // one: Manhattan, Lincoln O Street (also Pine Lake), Lincoln 27th, Grand Island, Kearney; two: Omaha Pacific (also
  // Maple and Center), St. Joseph, Liberty, Wornall; three: Lawrence (also Overland Park; Shawnee has no SD in Woven).
  // 18 Nov 2026: plus the Assistant Salon Director who runs each salon with no SD (Pine Lake; Maple and Center; Shawnee).
  // 19 Nov 2026, Madeline's attendee list ("We will have SD and ASD roles on these for the STC side"): every SD and ASD
  // she named, in her order, after the DM who hosts it. Their titles (SD, ASD, District Manager) are in KNOWN_ROLES.
  // 7 Dec 2026 (Madeline): Sydney Young is no longer on NE Central; her account loses the meeting's role
  // (20261230120000_l10_sd_access_dec7.sql). Sarah Cotton opens every SD L10 by role, and is listed on her own only.
  // January 2027 (Madeline, 28 Dec 2026): the Lincoln salons join Sarah's district, so Brandi, Kateryna and Taylor move to
  // Omaha NE. St. Joseph leaves it with no DM; Madeline covers it and Kylie joins the Kansas City meeting.
  "stc-sd-one": ["Kivryn", "Machelle", "Kammala", "Allison"],
  "stc-sd-two": ["Sarah", "Savana", "Courtnee", "Erin", "Kristin", "Kailey", "Aundasey", "Carly", "Grace", "Brandi", "Kateryna", "Taylor"],
  "stc-sd-three": ["Shelley", "Veronica", "Kaitlyn", "Kylie"],
  // 16 Dec 2026 (Pau): the attendees of their Bloom Growth meetings (286597 and 32570). 17 Dec 2026 (Pau: "yes give DJ
  // access"): plus DJ, who owns every Crunch metric.
  hr: ["Marissa", "Colene", "Paulyne"],
  crunch: ["Marissa", "DJ", "Paulyne"],
  // 22 Dec 2026 (Pau): only Marissa, Curt and Madeline.
  "ai-simply-done": ["Marissa", "Curt", "Maddie"],
};

/** Who runs each meeting live. */
export const MEETING_LEADER: Record<MeetingKey, string> = {
  leadership: "Curt",
  "stc-dm": "Maddie",
  "bcs-dm": "Marissa",
  "bcs-gm": "Marissa",
  maintenance: "Marissa",
  // NE Central has no DM since 7 Dec 2026; Madeline, who leads the STC DM L10, is its interim leader (Pau).
  "stc-sd-one": "Maddie",
  "stc-sd-two": "Sarah",
  "stc-sd-three": "Shelley",
  hr: "Marissa",
  crunch: "Marissa",
  "ai-simply-done": "Marissa",
};

export type AgendaKey = "business-best" | "scorecard" | "rocks" | "headlines" | "todos" | "ids" | "conclude";

export interface AgendaSection {
  key: AgendaKey;
  title: string;
  minutes: number;
}

export const AGENDA: AgendaSection[] = [
  { key: "business-best", title: "Segue · Business Best", minutes: 5 },
  { key: "scorecard", title: "Scorecard", minutes: 5 },
  { key: "rocks", title: "Rock Review", minutes: 5 },
  { key: "headlines", title: "People Headlines", minutes: 5 },
  { key: "todos", title: "To-Do List", minutes: 5 },
  { key: "ids", title: "IDS · Issues", minutes: 60 },
  { key: "conclude", title: "Conclude", minutes: 5 },
];

/**
 * Whether a meeting shows the Reference views (Business Plan and Accountability Chart). The STC DM L10 does not (its
 * leader's request, 13 Nov 2026), nor the BCS DM L10 (the owner's decision, 15 Nov 2026,
 * supabase/migrations/20261204120000_l10_partner_ask_bubbles.sql): such a meeting's page has no Reference block, refuses those views, its report leaves them out,
 * the assistant will not read them, and the database keeps them out of everything it sends for that meeting
 * (supabase/migrations/20261203120000_l10_stc_dm_no_reference.sql). Leadership L10 members and hub admins keep the
 * company Business Plan and org chart through the Leadership L10, unchanged.
 */
export const NO_REFERENCE: readonly string[] = ["stc-dm", "bcs-dm", "bcs-gm", ...STC_SD_KEYS, "hr", "crunch", "ai-simply-done"];
export const hasReference = (key: string): boolean => !NO_REFERENCE.includes(key);

/**
 * The meetings whose scorecard is set up by location, one block of metrics per store (Pau, 7 Dec 2026: "create
 * dividers between stores ... remove the 'who' under the store scorecards since these are set up by location"): the
 * STC SD L10s and the BCS GM L10. Their scorecard has a divider headed by the store's name between stores, and no Who
 * column.
 */
export const SCORECARD_BY_LOCATION: Readonly<Record<string, LocationMode>> = {
  // The SD L10s name the salon in the metric ("Omaha Maple · YOY Revenue"); the GM L10 makes each store the owner.
  "bcs-gm": "owner",
  ...Object.fromEntries(STC_SD_KEYS.map((k) => [k, "metric" as const])),
};
export const scorecardByLocation = (key: string): LocationMode | undefined => SCORECARD_BY_LOCATION[key];

/** What each person shares in the segue: "Business Best", except the DM L10s' AI round (their Bloom Growth agendas). */
/**
 * The BCS GM L10 and the STC SD L10s (17 Nov 2026: "We don't use rocks at the GM/SD level, so the agenda for both should
 * be: 1. Segue 2. Scorecard 3. To-dos 4. IDS 5. Conclude"), in their 60 minutes.
 */
const NO_ROCKS_AGENDA: AgendaSection[] = [
  { key: "business-best", title: "Segue", minutes: 5 },
  { key: "scorecard", title: "Scorecard", minutes: 5 },
  { key: "todos", title: "To-dos", minutes: 5 },
  { key: "ids", title: "IDS", minutes: 40 },
  { key: "conclude", title: "Conclude", minutes: 5 },
];

/**
 * The Maintenance L10 is 60 minutes (its cadence and its calendar length): the full agenda with IDS at 30, so the agenda
 * adds up to the length the header shows (Pau, 16 Dec 2026: the header said 60 min while the agenda added up to 90).
 */
const MAINTENANCE_AGENDA: AgendaSection[] = AGENDA.map((a) => (a.key === "ids" ? { ...a, minutes: 30 } : a));

/** The JBA HR L10 and the Crunch L10 run their Bloom Growth agendas (meetings 286597 and 32570, read 16 Dec 2026). */
const HR_AGENDA: AgendaSection[] = [
  { key: "rocks", title: "Goals", minutes: 3 },
  { key: "todos", title: "To-dos", minutes: 3 },
  { key: "ids", title: "Issues", minutes: 24 },
  { key: "conclude", title: "Wrap-up", minutes: 2 },
];
const CRUNCH_AGENDA: AgendaSection[] = [
  { key: "scorecard", title: "Scorecard", minutes: 12 },
  { key: "headlines", title: "People Headlines", minutes: 2 },
  { key: "todos", title: "To-do List", minutes: 5 },
  { key: "ids", title: "IDS", minutes: 35 },
  { key: "conclude", title: "Conclude", minutes: 1 },
];

/**
 * AI Simply Done (Marissa, 22 Dec 2026: "just need to have the business best and IDS sections, we do not need scorecards
 * or rocks"). Conclude stays, as in every meeting: it is where the to-dos made in IDS, the recap and the ratings are.
 */
const AI_SIMPLY_DONE_AGENDA: AgendaSection[] = [
  { key: "business-best", title: "Business Best", minutes: 5 },
  { key: "ids", title: "IDS", minutes: 50 },
  { key: "conclude", title: "Conclude", minutes: 5 },
];

/** The meetings without rocks: no Rock Review, no "Convert to Rock", no Goals page in the report. */
export const hasRocks = (key: string): boolean => agendaFor(key).some((a) => a.key === "rocks");

/** The meetings without a scorecard (AI Simply Done, HR): no Metrics page in the report. */
export const hasScorecard = (key: string): boolean => agendaFor(key).some((a) => a.key === "scorecard");

export function segueName(key: string): string {
  return key === "stc-dm" ? "AI Best Practice" : key === "bcs-dm" ? "AI Share" : "Business Best";
}

/**
 * The DM L10s run their Bloom Growth agendas exactly: the same sections, titles, order and minutes (the owner's request,
 * 15 Nov 2026; QA read them from Bloom: STC DM L10 = Bloom meeting 1675, BCS DM L10 = Bloom meeting 121717). Neither has
 * Headlines or Business Best. The section keys are the Hub's own, so saved meetings and ?view= links do not change.
 */
const BLOOM_AGENDAS: Record<string, AgendaSection[]> = {
  "stc-dm": [
    { key: "business-best", title: "AI Best Practice", minutes: 5 },
    { key: "scorecard", title: "Scorecard", minutes: 10 },
    { key: "rocks", title: "Rock Review", minutes: 8 },
    { key: "todos", title: "To-do List", minutes: 5 },
    { key: "ids", title: "IDS", minutes: 25 },
    { key: "conclude", title: "Conclude", minutes: 5 },
  ],
  "bcs-dm": [
    { key: "business-best", title: "AI Share", minutes: 5 },
    { key: "scorecard", title: "Metrics", minutes: 5 },
    { key: "rocks", title: "Rocks", minutes: 5 },
    { key: "todos", title: "To-dos", minutes: 5 },
    { key: "ids", title: "Issues", minutes: 45 },
    { key: "conclude", title: "Wrap-up", minutes: 5 },
  ],
  "bcs-gm": NO_ROCKS_AGENDA,
  "stc-sd-one": NO_ROCKS_AGENDA,
  "stc-sd-two": NO_ROCKS_AGENDA,
  "stc-sd-three": NO_ROCKS_AGENDA,
};

/** The meetings whose pages are laid out like Bloom Growth's (the owner's request, 15 Nov 2026): the DM L10s. */
export const bloomStyle = (key: string): boolean => key in BLOOM_AGENDAS;

/**
 * The leadership meeting has no Headlines and no To-Do List; their 10 minutes go to IDS (70), so it is the 90 minutes
 * its cadence says ("Mondays · 90 min"). The Maintenance L10 runs the full agenda in its 60 minutes (IDS 30). The DM L10s
 * follow their Bloom Growth agendas (above).
 */
export function agendaFor(key: string): AgendaSection[] {
  if (key === "maintenance") return MAINTENANCE_AGENDA;
  if (key === "hr") return HR_AGENDA;
  if (key === "crunch") return CRUNCH_AGENDA;
  if (key === "ai-simply-done") return AI_SIMPLY_DONE_AGENDA;
  if (key === "leadership") return AGENDA.filter((a) => a.key !== "headlines" && a.key !== "todos").map((a) => (a.key === "ids" ? { ...a, minutes: 70 } : a));
  return BLOOM_AGENDAS[key] ?? AGENDA;
}

/** A meeting's length: its agenda's total minutes. */
export function agendaMinutes(key: string): number {
  return agendaFor(key).reduce((t, a) => t + a.minutes, 0);
}

/**
 * The cadence line a meeting shows ("Tuesdays · 58 min"). The minutes are always the meeting's agenda total, so the words
 * can never drift from the agenda (QA, 15 Nov 2026, for the DM L10s; Pau, 17 Dec 2026, for every meeting: the STC DM and
 * BCS DM headers said 90 min while their agendas add up to 58 and 70). Display only: the calendar keeps its own length.
 */
export function cadenceLabel(key: string, cadence: string): string {
  const total = agendaMinutes(key);
  return /\d+\s*min/.test(cadence) ? cadence.replace(/\d+\s*min/, `${total} min`) : `${cadence} · ${total} min`;
}

/** Lovable's one-line hint under each section title. */
export const SECTION_HINTS: Record<AgendaKey, string> = {
  "business-best": "Round-robin: each person shares one business best, then you check them off.",
  scorecard: "Any metric off track from goal for two weeks becomes an issue.",
  rocks: "Quarterly rocks by owner: status, milestones and notes.",
  headlines: "News worth sharing: customers, team, wins.",
  todos: "Weekly commitments. Open to-dos carry forward.",
  ids: "Identify, Discuss, Solve. Rank your top three, then work them in order.",
  conclude: "Recap, cascade the message and rate the meeting.",
};

/**
 * The meetings that work IDS without ranking (no "Everyone's top three", Rank buttons or Priority badges), as they did
 * in Bloom Growth: the DM-type L10s (the team's choice, 14 Nov 2026). The others keep ranking.
 */
export const IDS_WITHOUT_RANKING: readonly string[] = ["stc-dm", "bcs-dm", "bcs-gm", ...STC_SD_KEYS];

/**
 * The meetings where the facilitator numbers this meeting's 1, 2 and 3 on the list itself, instead of per-person ranking
 * (the owner's request, 15 Nov 2026): the Leadership L10, and the Maintenance L10 (Marissa, 17 Dec 2026: "on IDS for
 * the Maintenance L10 it has everyone's top 3 box, can you remove that so we can number them like we do on the
 * leadership L10?"), and AI Simply Done, the same way. Their stored per-person votes stay in the data, unused.
 */
export const IDS_FACILITATOR_NUMBERING: readonly string[] = ["leadership", "maintenance", "ai-simply-done"];

export function idsNumbering(key: string | undefined): boolean {
  return IDS_FACILITATOR_NUMBERING.includes(key ?? "");
}

/** Per-person ranking ("Everyone's top three", Rank buttons): the meetings that neither skip ranking nor number it. */
export function idsRanking(key: string | undefined): boolean {
  return !IDS_WITHOUT_RANKING.includes(key ?? "") && !idsNumbering(key);
}

/** The IDS hint where the facilitator numbers the list. */
export const IDS_HINT_NUMBERING = "Identify, Discuss, Solve. Number the issues 1, 2, 3 in the order to work them, then solve them in that order.";

/** The IDS hint for a meeting without ranking. */
export const IDS_HINT_NO_RANKING = "Identify, Discuss, Solve. Work each issue through, then press Solve.";

/** The one-line hints for a meeting (the DM L10s' round-robin is about AI; no ranking line where IDS is not ranked). */
export function sectionHintsFor(key: string): Record<AgendaKey, string> {
  let hints = SECTION_HINTS;
  if (key === "stc-dm") hints = { ...hints, "business-best": "Round-robin: each person shares one AI best practice, then you check them off." };
  if (key === "bcs-dm") hints = { ...hints, "business-best": "Round-robin: each person shares one AI use or tip, then you check them off." };
  // The Bloom-style meetings number their issues too (17 Nov 2026).
  if (idsNumbering(key) || bloomStyle(key)) hints = { ...hints, ids: IDS_HINT_NUMBERING };
  else if (!idsRanking(key)) hints = { ...hints, ids: IDS_HINT_NO_RANKING };
  return hints;
}

/** Roles Lovable showed on the segue page, used when a meeting's saved attendees do not carry one. */
export const KNOWN_ROLES: Record<string, string> = {
  "Curt Bowen": "Visionary",
  "Marissa Lempka": "Integrator",
  "Madeline Patterson": "Operations",
  "Shelley Harrison": "District Manager",
  // The STC SD L10s show each person's role under their name (Madeline, 19 Nov 2026: "SD and ASD roles"), from Woven.
  "Sarah Cotton": "District Manager",
  ...Object.fromEntries(
    ["Kivryn", "Sydney", "Taylor", "Machelle", "Kammala", "Savana", "Courtnee", "Kristin", "Kailey", "Veronica"].map((f) => [FULL_NAMES[f], "SD"]),
  ),
  ...Object.fromEntries(
    ["Brandi", "Kateryna", "Allison", "Erin", "Kylie", "Aundasey", "Carly", "Grace", "Kaitlyn"].map((f) => [FULL_NAMES[f], "ASD"]),
  ),
};
