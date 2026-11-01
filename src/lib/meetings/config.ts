/**
 * Lovable's per-meeting configuration (lib/access.ts), carried over as it was:
 * who belongs to which meeting, who leads it, and the agenda. People are listed
 * by first name, as Lovable did; FULL_NAMES gives the name shown on the page
 * (exactly as Lovable had them, including the ones that are still a first name).
 */
export type MeetingKey = "leadership" | "stc-dm" | "bcs-dm" | "bcs-gm" | "maintenance";

export const MEETING_KEYS: readonly MeetingKey[] = ["leadership", "stc-dm", "bcs-dm", "bcs-gm", "maintenance"];

export function isMeetingKey(value: string): value is MeetingKey {
  return (MEETING_KEYS as readonly string[]).includes(value);
}

/** Lovable's order (Leadership, STC DM, BCS DM, BCS GM, Maintenance). The database lists meetings alphabetically; anything unknown goes last. */
export function orderMeetings<T extends { key: string }>(meetings: T[]): T[] {
  const rank = (k: string) => {
    const i = (MEETING_KEYS as readonly string[]).indexOf(k);
    return i < 0 ? MEETING_KEYS.length : i;
  };
  return [...meetings].sort((a, b) => rank(a.key) - rank(b.key));
}

export const FULL_NAMES: Record<string, string> = {
  Curt: "Curt Bowen",
  Marissa: "Marissa Lempka",
  Maddie: "Madeline Patterson",
  DJ: "DJ Wade",
  Sarah: "Sarah Cotton",
  Rachael: "Rachael Dugan",
  Colene: "Colene Schildt",
  Cory: "Cory Frasier",
  Caden: "Caden",
  Jon: "Jon",
  Crystal: "Crystal",
  Amber: "Amber Needham",
};

const LEADERS = ["Curt", "Marissa", "Maddie"];

/** Curt, Marissa and Maddie attend every meeting. */
export const MEMBERS: Record<MeetingKey, string[]> = {
  leadership: [...LEADERS],
  "stc-dm": [...LEADERS, "DJ", "Colene", "Sarah", "Rachael"],
  "bcs-dm": [...LEADERS, "Colene", "DJ", "Amber", "Crystal"],
  "bcs-gm": [...LEADERS],
  maintenance: [...LEADERS, "Jon", "Caden"],
};

/** Who runs each meeting live. */
export const MEETING_LEADER: Record<MeetingKey, string> = {
  leadership: "Curt",
  "stc-dm": "Maddie",
  "bcs-dm": "Marissa",
  "bcs-gm": "Marissa",
  maintenance: "Marissa",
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
  { key: "headlines", title: "Customer / Employee Headlines", minutes: 5 },
  { key: "todos", title: "To-Do List", minutes: 5 },
  { key: "ids", title: "IDS · Issues", minutes: 60 },
  { key: "conclude", title: "Conclude", minutes: 5 },
];

/** The leadership meeting has no Headlines and no To-Do List. */
export function agendaFor(key: string): AgendaSection[] {
  return key === "leadership" ? AGENDA.filter((a) => a.key !== "headlines" && a.key !== "todos") : AGENDA;
}

/** Lovable's one-line hint under each section title. */
export const SECTION_HINTS: Record<AgendaKey, string> = {
  "business-best": "Round-robin: each person shares one business best, then you check them off.",
  scorecard: "Any metric off track from goal for two weeks becomes an issue.",
  rocks: "Quarterly rocks by owner: status, milestones and notes.",
  headlines: "Customer and employee headlines to share with the team.",
  todos: "Weekly commitments. Open to-dos carry forward.",
  ids: "Identify, Discuss, Solve. Rank your top three, then work them in order.",
  conclude: "Recap, cascade the message and rate the meeting.",
};

/** Roles Lovable showed on the segue page, used when a meeting's saved attendees do not carry one. */
export const KNOWN_ROLES: Record<string, string> = {
  "Curt Bowen": "Visionary",
  "Marissa Lempka": "Integrator",
  "Madeline Patterson": "Operations",
};
