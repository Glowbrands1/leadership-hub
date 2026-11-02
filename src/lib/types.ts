export type RegionCode = "NE" | "KS" | "MO";
export type RegionFilter = RegionCode | "ALL";

export const REGIONS: { code: RegionCode; name: string }[] = [
  { code: "NE", name: "Nebraska" },
  { code: "KS", name: "Kansas" },
  { code: "MO", name: "Missouri" },
];

export type HvacStatus = "Current" | "Due soon" | "Overdue";

export interface HvacUnit {
  id: string;
  label: string;
  lastService: string; // ISO date
  intervalDays: number;
  notes?: string;
}

export interface TeamMember {
  name: string;
  role: string;
  since: string; // ISO date
}

export interface SalonDocument {
  name: string;
  category: "Permit" | "Inspection" | "Insurance" | "Equipment" | "Floorplan";
  updated: string; // ISO date
}

export interface Location {
  id: string;
  name: string;
  region: RegionCode;
  address: string;
  squareFeet: number;
  tanningRooms: number;
  spaSuites: number;
  director: string;
  hvac: HvacUnit[];
  team: TeamMember[];
  documents: SalonDocument[];
}

export type RockStatus = "On track" | "At risk" | "Off track" | "Done";

export interface Rock {
  id: string;
  title: string;
  owner: string;
  due?: string;
  status: RockStatus;
}

export interface Measurable {
  id: string;
  name: string;
  owner: string;
  goal: number;
  direction: "atLeast" | "atMost";
  unit: "currency" | "count" | "percent";
  /** Display text for the goal, e.g. "> $14". Falls back to direction + goal. */
  goalText?: string;
  /** Goal is a target band, so values are never flagged off track. */
  bidirectional?: boolean;
  /** One value per week in SCORECARD_WEEKS (null = not entered yet). */
  weeks: (number | null)[];
}

export interface Todo {
  id: string;
  title: string;
  owner: string;
  due: string;
  done: boolean;
  locationId?: string;
}

export interface Issue {
  id: string;
  title: string;
  owner: string;
  locationId?: string;
  detail?: string;
}

export interface PastMeeting {
  id: string;
  date: string;
  rating: number;
  issuesSolved: number;
  todosCompleted: number;
  durationMin: number;
}

export interface OrgRole {
  id: string;
  name: string | null; // null = open seat
  title: string;
  level: 1 | 2 | 3 | 4 | 5;
  region: RegionCode | null; // null = spans all regions
  structural?: boolean; // shown dashed: seat shown for structure
  responsibilities?: string[];
}

export interface LeaseDocument {
  name: string;
  pages: number;
  uploaded: string;
}

export interface Lease {
  id: string;
  locationId: string;
  landlord: string;
  start: string;
  expires: string;
  monthlyRent: number;
  noticeDue: string;
  renewalOptions: string;
  escalations: string;
  camNnn: string;
  documents: LeaseDocument[];
}

export type LeaseStatus = "Active" | "Notice soon" | "Expiring";
