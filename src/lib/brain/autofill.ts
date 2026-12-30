import { ORG_ROLES } from "@/lib/data/org";
import { KNOWN_ROLES } from "@/lib/meetings/config";

/** Who gets what in Company Brain, suggested from what the Hub already knows. Pure, so the page, the action and the tests agree. */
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
  /** Their job in Ask Sunny or Ask Bubbles, for someone without a Hub account. */
  app_role?: string | null;
  /** Set by an admin on the page (app.brain_companies), or the app a new person came from: wins over what the Hub works out. */
  company?: Company | null;
  /** The stores their Ask Sunny or Ask Bubbles account is for (stores.server.ts), as codes in STORES. */
  assigned?: readonly string[];
}

/** Roles in Ask Sunny and Ask Bubbles, as the Woven sync sends them. */
const APP_TITLES: Record<string, string> = {
  salon_director: "Salon Director",
  assistant_salon_director: "Assistant Salon Director",
  location_manager: "General Manager",
  assistant_manager: "Assistant General Manager",
  district_manager: "District Manager",
  regional_manager: "Regional Manager",
};
/** Pau Co is Paulyne Camacho's account. */
const EXECUTIVES = ["curt bowen", "marissa lempka", "madeline patterson", "pau co", "paulyne camacho"];
/** Whose private folder in the brain is whose: the brain names them by first name. */
const OWN_FOLDER: Record<string, string> = { "curt bowen": "Curt", "marissa lempka": "Marissa", "madeline patterson": "Maddie" };
/** On the BCS GM L10 as Assistant General Managers of a store with no GM (Woven, 18 Nov 2026; see FULL_NAMES in meetings/config.ts). */
const ASSISTANT_GMS = ["Aliza Bourne", "Ella Johnson", "Jessa McTighe"];

const nameKey = (name: string) => name.trim().toLowerCase();
const orgTitles = (name: string) => ORG_ROLES.filter((r) => r.name && nameKey(r.name) === nameKey(name)).map((r) => r.title);

/** Job titles, best first: the org chart, then the titles shown in the L10s, then being a GM on the BCS GM L10. */
function titles(person: HubPerson): string[] {
  const known = KNOWN_ROLES[person.name.trim()] ?? APP_TITLES[person.app_role ?? ""];
  const found = [...orgTitles(person.name), ...(known ? [known] : [])];
  if (found.length) return found;
  if (ASSISTANT_GMS.some((n) => nameKey(n) === nameKey(person.name))) return ["AGM"];
  return person.rooms.some((r) => r.key === "bcs-gm") ? ["GM"] : [];
}

export const jobTitle = (person: HubPerson): string | null => titles(person)[0] ?? null;

/** What someone's suggested access follows from: their job. */
export type Kind = "executive" | "hr" | "dm" | "store" | "maintenance" | "other";

/** Whole words only: a DMIT is not a DM. */
function kindOf(person: HubPerson): Kind {
  if (EXECUTIVES.includes(nameKey(person.name))) return "executive";
  const has = (words: RegExp) => titles(person).some((t) => words.test(t));
  if (has(/\b(Human Resources|HR)\b/)) return "hr";
  if (has(/\b(DM|RDO|District Manager|Regional Manager)\b/)) return "dm";
  if (has(/\b(GM|AGM|SD|ASD|General Manager|Salon Director)\b/)) return "store";
  if (has(/\bMaintenance\b/) || person.rooms.some((r) => r.key === "maintenance")) return "maintenance";
  return "other";
}

const ROLE_OF: Record<Kind, BrainRole> = { executive: "leadership", hr: "manager", dm: "manager", store: "staff", maintenance: "manager", other: "staff" };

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

/**
 * The stores a link can be limited to, by the code Ask Sunny and Ask Bubbles know them by. That code is what the brain
 * matches exactly; it matches names loosely. Not the numbers in company-locations.ts: those differ for Buff City Soap
 * (Dawley Farms is 0309 there, which is Kearney's code in Sun Tan City).
 */
export const STORES: Record<OpsBrand, { code: string; name: string }[]> = {
  stc: [
    { code: "0307", name: "Grand Island" },
    { code: "0394", name: "Kansas City Liberty" },
    { code: "0306", name: "Kansas City Wornall" },
    { code: "0309", name: "Kearney" },
    { code: "0468", name: "Lawrence" },
    { code: "0310", name: "Lincoln 27th Street" },
    { code: "0311", name: "Lincoln O Street" },
    { code: "0312", name: "Lincoln Pine Lake" },
    { code: "0462", name: "Manhattan" },
    { code: "0313", name: "Omaha 132nd and Maple" },
    { code: "0314", name: "Omaha 144th and Center" },
    { code: "0410", name: "Omaha Pacific" },
    { code: "0476", name: "Overland Park" },
    { code: "0463", name: "Shawnee Mission Pkwy" },
    { code: "0495", name: "St Joseph" },
  ],
  bcs: [
    { code: "67", name: "Bellevue" },
    { code: "338", name: "Dawley Farms" },
    { code: "236", name: "Grand Island" },
    { code: "66", name: "Kearney" },
    { code: "219", name: "Lee's Summit" },
    { code: "264", name: "Omaha Dodge" },
    { code: "225", name: "Sioux Falls" },
  ],
};
/** The stores of a company. For both, the name says which: each has a Kearney and a Grand Island. */
export const storesOf = (company: Company | null) =>
  company === "both" ? [...STORES.stc.map((s) => ({ ...s, name: `${s.name} (Sun Tan City)` })), ...STORES.bcs.map((s) => ({ ...s, name: `${s.name} (Buff City Soap)` }))] : company ? STORES[company] : [];

/** Leadership and DMs always have every store. */
export const takesStores = (role: BrainRole, kind: Kind) => role !== "leadership" && kind !== "dm" && kind !== "executive";
/** SD, ASD, GM and AGM links need a store: to the brain, none means every store. */
export const needsStore = (a: Pick<Access, "role" | "stores">, kind: Kind) => kind === "store" && takesStores(a.role, kind) && a.stores.length === 0;

/** The brain's departments, and which department each L10 room belongs to. Loaded from the brain, never kept here. */
export interface Catalog {
  departments: string[];
  /** Those of them that are one leader's own: suggested only to their owner, ticked by hand for anyone else. */
  private: string[];
  rooms: Record<string, string>;
}
const EMPTY: Catalog = { departments: [], private: [], rooms: {} };

/** What a link lets someone do. */
export interface Access {
  role: BrainRole;
  company: Company | null;
  /** The departments they can read. */
  departments: string[];
  /** The departments they can add notes to. */
  writes: string[];
  /** Codes in STORES. None means every store. */
  stores: string[];
  /** Their own L10 rooms. Leadership always has every room. */
  hub: boolean;
  confidential: boolean;
}

/** The suggested access, which the admin can change before creating, and what it follows from. */
export interface BrainAutofill extends Access {
  kind: Kind;
  /** The department the person is listed under. */
  home: string;
  /** Their name EXACTLY as the L10 member lists write it; empty when they are on none. */
  hubMemberName: string;
  /** The stores of their app accounts, in either company. */
  assigned: string[];
}

const OPS: Record<OpsBrand, string> = { stc: "Ops-Sun-Tan-City", bcs: "Ops-Buff-City-Soap" };
const opsOf = (company: Company | null) => (company === "both" ? [OPS.stc, OPS.bcs] : company ? [OPS[company]] : []);

/** The brain takes one brand; for both it reads the brands off the departments, so without both Ops ones a link has none. */
export const bothNeedsOps = (a: Pick<Access, "company" | "departments">) => a.company === "both" && !opsOf("both").every((d) => a.departments.includes(d));

/** The suggested departments for a job, access level and company, of those the brain has. */
export function suggestedDepartments(person: { name: string; kind: Kind }, role: BrainRole, company: Company | null, { departments, private: folders }: Pick<Catalog, "departments" | "private">): string[] {
  if (role === "leadership") return departments.filter((d) => !folders.includes(d) || OWN_FOLDER[nameKey(person.name)] === d);
  const wanted = ["SOPs", "Training-AI"];
  if (role === "manager" && person.kind === "hr") wanted.push("People-HR");
  else if (role === "manager" && person.kind === "maintenance") wanted.push("Maintenance");
  else {
    wanted.push(...opsOf(company));
    if (role === "manager") wanted.push("Maintenance", "Marketing");
  }
  return departments.filter((d) => wanted.includes(d));
}

/** The suggested departments and stores for an access level and company. Managers do not add to Leadership; Staff add only to their own notes. */
export function suggested(person: { name: string; kind: Kind; assigned: readonly string[] }, role: BrainRole, company: Company | null, catalog: Pick<Catalog, "departments" | "private">): Pick<Access, "departments" | "writes" | "stores"> {
  const departments = suggestedDepartments(person, role, company, catalog);
  return {
    departments,
    writes: role === "leadership" ? departments : role === "manager" ? departments.filter((d) => d !== "Leadership") : [],
    stores: takesStores(role, person.kind) ? storesOf(company).map((s) => s.code).filter((code) => person.assigned.includes(code)) : [],
  };
}

/** The departments offered for a person: the shared ones, their own private folder, and any their link already has. */
export const offeredDepartments = (name: string, { departments, private: folders }: Pick<Catalog, "departments" | "private">, current: Pick<Access, "departments" | "writes"> | null) =>
  departments.filter((d) => !folders.includes(d) || OWN_FOLDER[nameKey(name)] === d || current?.departments.includes(d) || current?.writes.includes(d));

/** Only leadership and HR can be given confidential notes. */
export const mayBeConfidential = (role: BrainRole, kind: Kind) => role === "leadership" || kind === "hr";
/** No company, or a Staff link for both: a company has to be chosen first. */
export const needsBrand = (a: Pick<Access, "role" | "company">) => !a.company || !linkCovers(a.role, a.company);

function homeOf(person: HubPerson, kind: Kind, company: Company | null, rooms: Record<string, string>): string {
  if (kind === "executive") return "Leadership";
  if (kind === "hr") return "People-HR";
  if (kind === "maintenance") return "Maintenance";
  if (titles(person).some((t) => /\b(Account\w*|Payroll)\b/.test(t))) return "Finance-Accounting";
  if (company && company !== "both") return OPS[company];
  return person.rooms.map((r) => rooms[r.key]).find(Boolean) ?? "Other";
}

export function autofill(person: HubPerson, catalog: Catalog = EMPTY): BrainAutofill {
  const kind = kindOf(person);
  const role = ROLE_OF[kind];
  const company = person.company ?? (kind === "executive" ? "both" : opsBrand(person));
  const assigned = [...(person.assigned ?? [])];
  return {
    kind,
    role,
    company,
    ...suggested({ name: person.name, kind, assigned }, role, company, catalog),
    hub: role === "leadership" || person.rooms.length > 0,
    confidential: mayBeConfidential(role, kind),
    home: homeOf(person, kind, company, catalog.rooms),
    hubMemberName: person.rooms[0]?.member ?? "",
    assigned,
  };
}

/** Why this access cannot be given to this person, or null. The page and the server both ask. `departments`: those offered. */
export function accessProblem(a: Access, fill: Pick<BrainAutofill, "kind" | "hubMemberName">, departments: readonly string[]): string | null {
  if (!a || !BRAIN_ROLES.includes(a.role)) return "Choose an access level.";
  if (!a.company || !COMPANIES.includes(a.company)) return "Choose a brand.";
  if (!linkCovers(a.role, a.company)) return "A Staff link covers one brand. Choose which one.";
  if (!Array.isArray(a.departments) || a.departments.length === 0) return "Choose at least one department.";
  if (!Array.isArray(a.writes) || [...a.departments, ...a.writes].some((d) => !departments.includes(d))) return "One of those departments is not in Company Brain. Refresh the page.";
  if (bothNeedsOps(a)) return "To cover both companies, tick both Ops departments, or choose one brand.";
  if (!Array.isArray(a.stores) || (a.stores.length > 0 && !takesStores(a.role, fill.kind))) return "Leadership and district managers have every store.";
  if (a.stores.some((s) => !storesOf(a.company).some(({ code }) => code === s))) return "One of those stores is not in the brand you chose.";
  if (needsStore(a, fill.kind)) return "Choose their store. Without one, the link would show every store.";
  if (a.role !== "leadership" && a.hub && !fill.hubMemberName) return "They are on no L10 room's member list, so there are no rooms to read.";
  if (a.confidential && !mayBeConfidential(a.role, fill.kind)) return "Confidential notes are for leadership and HR only.";
  return null;
}

/** "Ops-Sun-Tan-City" in words. */
export const departmentLabel = (d: string) => d.replace(/^People-HR$/, "People & HR").replace(/-/g, " ");

/** What the person's Hub account may do, in words, for the table. */
export function hubRoleLabel(roles: readonly string[]): string {
  if (roles.includes("hub_admin")) return "Hub admin";
  if (roles.includes("meeting_leadership")) return "Leadership";
  if (roles.some((r) => r.startsWith("salon_"))) return "Salon Details";
  if (roles.some((r) => r.startsWith("meeting_"))) return "L10 meetings";
  return roles.length ? "Hub member" : "No access";
}
