/**
 * Data shape of Marissa's Salon Details page (her build's salons.json), plus the
 * Hub additions written by tools/salon-import/make_dataset.py: a "baseline" copy
 * on room records that differ from the ZIP build, and the discrepancy register.
 */

export type Level = "l1" | "l2" | "l3" | "l4" | "vpro" | "spa" | "empty" | "util";

/** [position, quantity, wattage, part number, description] */
export type LampRow = [string, number | null, string, string, string];

export interface EquipmentModel {
  name: string;
  short: string;
  maker: string;
  level: Level;
  time: string;
  total?: number;
  lamps: LampRow[];
  lampNote?: string;
}

export interface Equipment {
  model: string;
  sn: string;
  time: string;
  variant: string;
  notes: string[];
  /** Asset tag, on the few beds that have one. */
  asset?: string;
  article?: string;
  mfg?: string;
  installed?: string;
}

export interface Room {
  id: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  level: Level;
  equip?: Equipment[];
  dims?: string;
  label?: string;
  mapLabel?: string;
  mapDesc?: string;
  standUp?: boolean;
  inactive?: boolean;
  /** The ZIP build's version of this record, when the live page differs. */
  baseline?: Omit<Room, "baseline">;
}

export interface Fixture {
  key: string;
  what: string;
  x: number;
  y: number;
  inside: boolean;
}

export interface Door {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RemovedBed {
  rm: string;
  sn: string;
  note: string;
  level: string;
}

export interface HvacUnit {
  tag: string;
  pos: string;
  make: string;
  model: string;
  /** Blank in the asset export is carried through as "". */
  tons: number | "";
  style: string;
  sn: string;
  type: string;
  duct: string;
  fuel: string;
  where: string;
  /** "Mon YYYY" */
  mfg: string;
  /** Age at build time; the Hub recomputes it from `mfg` and today's date. */
  age: number | null;
  installed: string;
  retired: boolean;
  retiredDate: string;
}

export interface Salon {
  code: string;
  state: string;
  name: string;
  brandCode: string;
  phone: string;
  address: string;
  asOf: string;
  sqft: string | null;
  sheet: string;
  rooms: Room[];
  fixtures: Fixture[];
  doors: Door[];
  removed: RemovedBed[];
  removedNote: string;
  hvac: HvacUnit[];
  tv: { counter: string; lobby: string; note: string };
  legend: string[];
  fixCounts: Record<string, number>;
  gaps: string[];
  leaseMinTons?: { tons: number; note: string };
  /** Breaker panels and circuits, for salons whose panel schedules have been recorded (read-only; changes by import). */
  electrical?: Electrical;
  /** The ZIP build's gap list, when the live page's differs. */
  baselineGaps?: string[];
}

export interface ElectricalPanel {
  id: string;
  make: string;
  model: string;
  rating: string;
  location: string;
  feeds: string;
}

export interface Circuit {
  panel: string;
  /** Breaker positions; several for a multi-pole breaker. */
  brk: (number | string)[];
  amps: number | null;
  /** Given when it differs from the number of positions. */
  poles?: number;
  /** Room numbers, utility-room labels, "Restrooms", or "RTU:<position>" for a rooftop unit. */
  rooms: string[];
  desc: string;
  label: string;
  /** Why this row needs checking (the schedule and the panel disagree); empty when it doesn't. */
  flag: string;
}

export interface Electrical {
  asOf: string;
  source: string;
  contact?: string;
  panels: ElectricalPanel[];
  circuits: Circuit[];
}

export interface Lease {
  location: string;
  landlord: string;
  expires: string;
  options: string;
  noticeDeadline: string;
  status: string;
  requiredAction: string;
  owner: string;
  center: string;
  landlordFull: string;
  share: string;
  termNote: string;
  optionsNote: string;
  hvacLease: {
    maintains: string;
    repairs: string;
    replaces: string;
    costPaidBy: string;
    cap: string;
    frequency: string;
    governing: string;
    gaps: string[];
  };
  cam: {
    structure: string;
    share: string;
    cap: string;
    adminFee: string;
    roofInCam: string;
    exclusions: string;
    audit: string;
    objection: string;
    risk: string;
  };
  directory: { landlordOfRecord: string; chain: string; manager: string; issues: string; priority: string };
  service: { contract: string; cadence: string; reporting: string; risk: string };
  quick: { service: string; replacement: string; limit: string; required: string; callFirst: string; ends: string };
  documents: string[];
}

export interface Action {
  n: number;
  action: string;
  location: string;
  codes: string[];
  why: string;
  owner: string;
  due: string;
  status: string;
}

export interface Billback {
  code: string;
  store: string;
  what: string;
  low: number;
  high: number;
  who: string;
  status: string;
  notes: string;
}

export type DiscrepancyStatus = "pending" | "disputed" | "stale" | "unconfirmed" | "confirmed" | "resolved";

export interface Discrepancy {
  id: string;
  area: string;
  status: DiscrepancyStatus;
  title: string;
  /** Salon codes; "*" means portfolio-wide. */
  salons?: string[];
  rooms?: { salon: string; room: string }[];
  serials?: string[];
  hvacTags?: string[];
  actions?: number[];
  /** Lease documents (file names as listed for that salon). */
  documents?: { salon: string; file: string }[];
  original: string;
  newer: string;
  evidence: string;
  handling: string;
  confirmWith: string;
}

export interface HubMeta {
  generatedAt: string;
  live: { sha256: string; version: string; publishedApprox: string };
  baseline: { sha256: string; packaged: string };
  differences: { rooms: number; labelOnly: number; equipment: number };
  discrepancies: Discrepancy[];
}

/** Edit bookkeeping for one row; the edit RPCs take `version` as the expected version. */
export interface RowMeta {
  version: number;
  origin: "import" | "manual";
  updated_by: string | null;
  updated_at: string | null;
}

export type MetaTable =
  | "salons"
  | "rooms"
  | "room_equipment"
  | "hvac_units"
  | "removed_beds"
  | "fixtures"
  | "doors"
  | "legend_items"
  | "leases"
  | "lease_documents"
  | "lease_actions"
  | "billbacks"
  | "equipment_models"
  | "discrepancies"
  | "manual_gap_notes"
  | "gap_resolutions"
  | "settings";

/**
 * table -> row key -> metadata. The key is the row's uuid, except salons (code), leases
 * (salon code), equipment_models (model key) and discrepancies (their id). Only the
 * database source provides it; the page does not read it yet.
 */
export type DatasetMeta = Record<MetaTable, Record<string, RowMeta>>;

export interface SalonDataset {
  MODELS: Record<string, EquipmentModel>;
  SALONS: Record<string, Salon>;
  LEASES: Record<string, Lease>;
  ACTIONS: Action[];
  BILLBACKS: Billback[];
  LEASE_META: { source: string; folder: string };
  HUB: HubMeta;
  meta?: DatasetMeta;
  /** Context for the live Data Gaps list (database source only). */
  gapctx?: import("./live-gaps").GapCtx;
  /** Which row each list entry is, in list order: ids.hvac_units[salon code][i] is SALONS[code].hvac[i]. */
  ids?: {
    hvac_units?: Record<string, string[]>;
    /** ids.rooms[code][i] is SALONS[code].rooms[i]. */
    rooms?: Record<string, string[]>;
    /** ids.room_equipment[code][i][j] is the j-th bed (equip[j]) of SALONS[code].rooms[i]. */
    room_equipment?: Record<string, string[][]>;
    fixtures?: Record<string, string[]>;
    doors?: Record<string, string[]>;
    legend_items?: Record<string, string[]>;
    lease_documents?: Record<string, string[]>;
    /** In ACTIONS / BILLBACKS order. */
    lease_actions?: string[];
    billbacks?: string[];
  };
}
