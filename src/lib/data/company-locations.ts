/**
 * Every real location of both companies, for the Home page. Names, store numbers, company and state only: no people,
 * no districts or regions (those hold a manager's personal name), no figures. Read from the Ask Sunny and Ask Bubbles
 * location lists; the state is the prefix of the store's name there.
 *
 * Sun Tan City stores that exist in Salon Details carry their salon code (e.g. KS-LAW), matched by name, so Home can link
 * to their HVAC and floorplan pages. Buff City Soap has no Salon Details pages; each of its stores carries its key in the
 * BCS Lease Book instead (Sioux Falls is "empire" there), so Home can link to its lease.
 */
export type CompanyId = "sun-tan-city" | "buff-city-soap";
export type StateCode = "NE" | "KS" | "MO" | "SD";

export interface CompanyLocation {
  id: string;
  name: string;
  company: CompanyId;
  state: StateCode;
  /** Sun Tan City: the 4-digit store number. */
  storeNumber?: string;
  /** Buff City Soap: the Woven number, where the store has one. */
  wovenNumber?: string;
  /** The Salon Details code, when that salon exists there. */
  salonCode?: string;
  /** Buff City Soap: the store's key in the BCS Lease Book (src/lib/data/lease-book.json). */
  leaseBookKey?: string;
  /** Buff City Soap: the store number its sales reports use (src/lib/bcs/metrics.ts BCS_STORES), for Home's MTD sales. */
  bcsStoreNumber?: string;
}

export const COMPANIES: { id: CompanyId; name: string }[] = [
  { id: "sun-tan-city", name: "Sun Tan City" },
  { id: "buff-city-soap", name: "Buff City Soap" },
];

export const STATES: { code: StateCode; name: string }[] = [
  { code: "NE", name: "Nebraska" },
  { code: "KS", name: "Kansas" },
  { code: "MO", name: "Missouri" },
  { code: "SD", name: "South Dakota" },
];

const stc = (storeNumber: string, state: StateCode, name: string, salonCode: string): CompanyLocation => ({
  id: `stc-${storeNumber}`,
  name,
  company: "sun-tan-city",
  state,
  storeNumber,
  salonCode,
});
const bcs = (id: string, state: StateCode, name: string, leaseBookKey: string, bcsStoreNumber: string, wovenNumber?: string): CompanyLocation => ({
  id: `bcs-${id}`,
  name,
  company: "buff-city-soap",
  state,
  ...(wovenNumber ? { wovenNumber } : {}),
  leaseBookKey,
  bcsStoreNumber,
});

export const COMPANY_LOCATIONS: CompanyLocation[] = [
  stc("0306", "MO", "Kansas City Wornall", "MO-WOR"),
  stc("0307", "NE", "Grand Island", "NE-GI"),
  stc("0309", "NE", "Kearney", "NE-KEA"),
  stc("0310", "NE", "Lincoln 27th Street", "NE-L27"),
  stc("0311", "NE", "Lincoln O Street", "NE-LO"),
  stc("0312", "NE", "Lincoln Pine Lake", "NE-LPL"),
  stc("0313", "NE", "Omaha 132nd and Maple", "NE-OM"),
  stc("0314", "NE", "Omaha 144th and Center", "NE-OC"),
  stc("0394", "MO", "Kansas City Liberty", "MO-LIB"),
  stc("0410", "NE", "Omaha Pacific", "NE-OP"),
  stc("0462", "KS", "Manhattan", "KS-MAN"),
  stc("0463", "KS", "Shawnee Mission Pkwy", "KS-SHA"),
  stc("0468", "KS", "Lawrence", "KS-LAW"),
  stc("0476", "KS", "Overland Park", "KS-OP"),
  stc("0495", "MO", "St Joseph", "MO-STJ"),
  bcs("grand-island", "NE", "Grand Island", "grand-island", "0236", "123"),
  bcs("lees-summit", "MO", "Lee's Summit", "lees-summit", "0219", "219"),
  bcs("omaha-dodge", "NE", "Omaha Dodge", "dodge", "0264", "225"),
  bcs("sioux-falls", "SD", "Sioux Falls", "empire", "0225", "264"),
  bcs("kearney", "NE", "Kearney", "kearney", "0066", "66"),
  bcs("bellevue", "NE", "Bellevue", "bellevue", "0067", "67"),
  bcs("dawley-farms", "SD", "Dawley Farms", "dawley", "0309"),
];

export const companyName = (id: CompanyId) => COMPANIES.find((c) => c.id === id)?.name ?? id;

export type CompanyFilter = CompanyId | "ALL";
export type StateFilter = StateCode | "ALL";

export function filterLocations(company: CompanyFilter, state: StateFilter): CompanyLocation[] {
  return COMPANY_LOCATIONS.filter((l) => (company === "ALL" || l.company === company) && (state === "ALL" || l.state === state));
}

export const COMPANY_OPTIONS: { value: CompanyFilter; label: string }[] = [{ value: "ALL", label: "All companies" }, ...COMPANIES.map((c) => ({ value: c.id as CompanyFilter, label: c.name }))];
export const STATE_OPTIONS: { value: StateFilter; label: string }[] = [{ value: "ALL", label: "All regions" }, ...STATES.map((s) => ({ value: s.code as StateFilter, label: s.name }))];

/** Where Home links to a Sun Tan City salon's HVAC and floorplan pages in Salon Details. */
export const salonLink = (code: string, tab: "hvac" | "plan") => `/salon/details?salon=${encodeURIComponent(code)}&tab=${tab}`;
