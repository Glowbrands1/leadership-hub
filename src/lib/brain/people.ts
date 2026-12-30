import { autofill, bothNeedsOps, hubRoleLabel, jobTitle, needsBrand, needsStore, type Access, type BrainAutofill, type BrainRoom, type Catalog, type Company } from "./autofill";

/** One row of public.hub_brain_people(), with the company set for them, if any (public.hub_brain_companies()). */
export interface BrainPersonRow {
  user_id: string | null;
  /** Someone new from the Woven sync, who has no Hub account: what they are known by instead of user_id. */
  woven_id?: string | null;
  name: string;
  roles: string[];
  rooms: BrainRoom[];
  /** Banned, deleted, or without any active role. */
  disabled: boolean;
  company?: Company | null;
  /** Their job in Ask Sunny or Ask Bubbles, for someone without a Hub account. */
  app_role?: string | null;
  /** The stores of their app accounts (stores.server.ts). */
  assigned?: readonly string[];
  link: { key_id: string; status: "active" | "revoked"; created_at: string } | null;
}

export type LinkStatus = "none" | "active" | "revoked";

/** One person as the page shows them. Holds no key: only the brain's key id. */
export interface BrainPerson {
  id: string;
  userId: string | null;
  /** What a link is created with: the account, or the Woven id of someone new. Null when only an old link is left. */
  createId: string | null;
  name: string;
  title: string | null;
  access: string;
  rooms: string[];
  disabled: boolean;
  status: LinkStatus;
  /** Set while the key still works in the brain, so there is something to revoke. */
  liveKeyId: string | null;
  fill: BrainAutofill;
  /** What their working link allows, as the brain has it. Null without one, or when the brain could not be asked. */
  current: Access | null;
}

/**
 * `live` is every working key the brain lists by id, with its access, or null when it could not be asked (the Hub's own record is shown).
 * A key revoked in the brain itself shows as revoked. A disabled person always shows as revoked, and keeps `liveKeyId`
 * while their key still works.
 */
export function toBrainPerson(row: BrainPersonRow, liveKeys: ReadonlyMap<string, Access> | null, catalog?: Catalog): BrainPerson {
  const live = row.link?.status === "active" && (!liveKeys || liveKeys.has(row.link.key_id));
  return {
    id: row.user_id ?? row.woven_id ?? `key:${row.link?.key_id}`,
    userId: row.user_id,
    createId: row.user_id ?? row.woven_id ?? null,
    name: row.name,
    title: jobTitle(row),
    access: row.user_id ? hubRoleLabel(row.roles) : row.woven_id ? "New from Woven, no Hub account yet" : "No longer on the list",
    rooms: [...new Set(row.rooms.map((r) => r.name))],
    disabled: row.disabled,
    status: !row.link ? "none" : live && !row.disabled ? "active" : "revoked",
    liveKeyId: live ? row.link!.key_id : null,
    fill: autofill(row, catalog),
    current: live ? (liveKeys?.get(row.link!.key_id) ?? null) : null,
  };
}

/** Who "Create links for everyone missing one" is for. Someone whose link was revoked is not: that was a decision. */
export const isMissingLink = (p: BrainPerson) => p.status === "none" && !p.disabled && !!p.createId;

/** Those of them who can be given their suggested access as it is. */
export const isReady = (p: BrainPerson) => isMissingLink(p) && !needsBrand(p.fill) && !bothNeedsOps(p.fill) && !needsStore(p.fill, p.fill.kind);

/** What the table shows: the link they have, else the suggestion. */
export const shownAccess = (p: BrainPerson): Access => p.current ?? p.fill;

/** People without access are left off the page, unless their link still works: that has to be revoked first. */
export const isListed = (p: BrainPerson) => !p.disabled || !!p.liveKeyId;
