import { ORG_ROLES } from "@/lib/data/org";
import { KNOWN_ROLES } from "@/lib/meetings/config";

/** What a new Company Brain link is filled in with, from what the Hub already knows. Pure, so the page, the action and the tests agree. */
export const BRAIN_ROLES = ["leadership", "manager", "staff"] as const;
export type BrainRole = (typeof BRAIN_ROLES)[number];
export const OPS_BRANDS = ["stc", "bcs"] as const;
export type OpsBrand = (typeof OPS_BRANDS)[number];
/** What can be set for a person. The brain narrows only a staff link to one company; the other roles read both. */
export const COMPANIES = [...OPS_BRANDS, "both"] as const;
export type Company = (typeof COMPANIES)[number];
export const linkCovers = (role: BrainRole, company: Company) => role !== "staff" || company !== "both";

export interface BrainRoom {
  key: string;
  name: string;
  /** The person's name EXACTLY as written in l10.meeting_members. */
  member: string;
}
export interface HubPerson {
  name: string;
  roles: readonly string[];
  rooms: readonly BrainRoom[];
  /** Set by an admin on the page (app.brain_companies): wins over what the Hub works out. */
  company?: Company | null;
}

const LEADERSHIP = ["curt bowen", "marissa lempka", "madeline patterson"];
/** On the BCS GM L10 as Assistant General Managers of a store with no GM (Woven, 18 Nov 2026; see FULL_NAMES in meetings/config.ts). */
const ASSISTANT_GMS = ["Aliza Bourne", "Ella Johnson", "Jessa McTighe"];

const nameKey = (name: string) => name.trim().toLowerCase();
const orgTitles = (name: string) => ORG_ROLES.filter((r) => r.name && nameKey(r.name) === nameKey(name)).map((r) => r.title);

/** Job titles, best first: the org chart, then the titles shown in the L10s, then being a GM on the BCS GM L10. */
function titles(person: HubPerson): string[] {
  const known = KNOWN_ROLES[person.name.trim()];
  const found = [...orgTitles(person.name), ...(known ? [known] : [])];
  if (found.length) return found;
  if (ASSISTANT_GMS.some((n) => nameKey(n) === nameKey(person.name))) return ["AGM"];
  return person.rooms.some((r) => r.key === "bcs-gm") ? ["GM"] : [];
}

export const jobTitle = (person: HubPerson): string | null => titles(person)[0] ?? null;

/** District Managers, General Managers and Salon Directors. Not "ASD", "AGM", "DMIT" or "RDO": whole words only. */
const isManagerTitle = (title: string) => /\b(DM|GM|SD|District Manager|General Manager|Salon Director)\b/.test(title) && !/\bAssistant\b/.test(title);

export function brainRole(person: HubPerson): BrainRole {
  if (LEADERSHIP.includes(nameKey(person.name))) return "leadership";
  return titles(person).some(isManagerTitle) ? "manager" : "staff";
}

const brandOfKey = (key: string): OpsBrand | null => (/^(meeting_)?stc[-_]/.test(key) ? "stc" : /^(meeting_)?bcs[-_]/.test(key) ? "bcs" : null);

/**
 * The person's brand when nobody has set one. It comes from their org chart title ("STC RDO", "BCS DM"),
 * else from their L10s when they all belong to one brand. Anyone company-wide or in both brands is null: an
 * admin sets it on the page, rather than the Hub guessing.
 */
export function opsBrand(person: HubPerson): OpsBrand | null {
  const only = (brands: (OpsBrand | null)[]) => (brands.length > 0 && brands.every((b) => b && b === brands[0]) ? brands[0] : null);
  const titled = orgTitles(person.name).flatMap((t) => (/\bSTC\b/.test(t) ? ["stc" as const] : /\bBCS\b/.test(t) ? ["bcs" as const] : []));
  if (titled.length) return only(titled);
  return only([...person.rooms.map((r) => r.key), ...person.roles.filter((r) => r.startsWith("meeting_"))].map(brandOfKey));
}

export interface BrainAutofill {
  role: BrainRole;
  company: Company | null;
  hubAccess: boolean;
  hubMemberName: string;
}

export function autofill(person: HubPerson): BrainAutofill {
  return {
    role: brainRole(person),
    company: person.company ?? opsBrand(person),
    hubAccess: person.rooms.length > 0,
    hubMemberName: person.rooms[0]?.member ?? "",
  };
}

/** What the person's Hub account may do, in words, for the table. */
export function hubRoleLabel(roles: readonly string[]): string {
  if (roles.includes("hub_admin")) return "Hub admin";
  if (roles.includes("meeting_leadership")) return "Leadership";
  if (roles.some((r) => r.startsWith("salon_"))) return "Salon Details";
  if (roles.some((r) => r.startsWith("meeting_"))) return "L10 meetings";
  return roles.length ? "Hub member" : "No access";
}
