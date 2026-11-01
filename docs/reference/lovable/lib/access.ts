export type MeetingKey = "leadership" | "stc-dm" | "bcs-dm" | "bcs-gm" | "maintenance";

export interface Meeting {
  key: MeetingKey;
  name: string;
  team: string;
  cadence: string;
  description: string;
  members: string[];
}

export const PEOPLE = [
  "Curt",
  "Marissa",
  "Maddie",
  "DJ",
  "Sarah",
  "Rachael",
  "Colene",
  "Cory",
  "Caden",
  "Jon",
  "Crystal",
  "Amber",
] as const;
export type Person = (typeof PEOPLE)[number];

// Curt, Marissa, and Maddie attend every meeting.
const ALWAYS = ["Curt", "Marissa", "Maddie"] as const;

export const MEETINGS: Meeting[] = [
  {
    key: "leadership",
    name: "Leadership L10",
    team: "Executive Team",
    cadence: "Mondays · 90 min",
    description: "Vision, scorecard, rocks, and top-priority issues for the leadership team.",
    members: [...ALWAYS],
  },
  {
    key: "stc-dm",
    name: "STC DM L10",
    team: "STC District Managers",
    cadence: "Tuesdays · 90 min",
    description: "STC district operations, staffing, and regional priorities.",
    members: [...ALWAYS, "DJ", "Colene", "Sarah", "Rachael"],
  },
  {
    key: "bcs-dm",
    name: "BCS DM L10",
    team: "BCS District Managers",
    cadence: "Tuesdays · 90 min",
    description: "BCS district operations, staffing, and regional priorities.",
    members: [...ALWAYS, "Colene", "DJ", "Amber", "Crystal"],
  },
  {
    key: "bcs-gm",
    name: "BCS GM L10",
    team: "BCS General Managers",
    cadence: "Wednesdays · 60 min",
    description: "BCS GM-level performance, escalations, and store priorities.",
    members: [...ALWAYS],
  },
  {
    key: "maintenance",
    name: "Maintenance L10",
    team: "Maintenance Crew",
    cadence: "Thursdays · 60 min",
    description: "Preventive maintenance, work orders, and equipment health.",
    members: [...ALWAYS, "Jon", "Caden"],
  },
];

export function canAccess(person: Person | null, key: MeetingKey): boolean {
  if (!person) return false;
  const m = MEETINGS.find((x) => x.key === key);
  return !!m?.members.includes(person);
}

/** The person who runs each meeting live (controls the shared timer). */
export const LEADERS: Record<MeetingKey, Person> = {
  leadership: "Curt",
  "stc-dm": "Maddie",
  "bcs-dm": "Marissa",
  "bcs-gm": "Marissa",
  maintenance: "Marissa",
};

export function isLeader(person: Person | null, key: MeetingKey): boolean {
  return !!person && LEADERS[key] === person;
}


// Display names used for rock ownership.
export const FULL_NAMES: Record<Person, string> = {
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
