import { autofill, hubRoleLabel, jobTitle, type BrainAutofill, type BrainRoom, type Company } from "./autofill";

/** One row of public.hub_brain_people(), with the company set for them, if any (public.hub_brain_companies()). */
export interface BrainPersonRow {
  user_id: string | null;
  name: string;
  roles: string[];
  rooms: BrainRoom[];
  /** Banned, deleted, or without any active role. */
  disabled: boolean;
  company?: Company | null;
  link: { key_id: string; status: "active" | "revoked"; created_at: string } | null;
}

export type LinkStatus = "none" | "active" | "revoked";

/** One person as the page shows them. Holds no key: only the brain's key id. */
export interface BrainPerson {
  id: string;
  userId: string | null;
  name: string;
  title: string | null;
  access: string;
  rooms: string[];
  disabled: boolean;
  status: LinkStatus;
  /** Set while the key still works in the brain, so there is something to revoke. */
  liveKeyId: string | null;
  fill: BrainAutofill;
}

/**
 * `liveIds` is every working key the brain lists, or null when it could not be asked (the Hub's own record is shown).
 * A key revoked in the brain itself shows as revoked. A disabled person always shows as revoked, and keeps `liveKeyId`
 * while their key still works.
 */
export function toBrainPerson(row: BrainPersonRow, liveIds: ReadonlySet<string> | null): BrainPerson {
  const live = row.link?.status === "active" && (!liveIds || liveIds.has(row.link.key_id));
  return {
    id: row.user_id ?? `key:${row.link?.key_id}`,
    userId: row.user_id,
    name: row.name,
    title: jobTitle(row),
    access: row.user_id ? hubRoleLabel(row.roles) : "Account deleted",
    rooms: [...new Set(row.rooms.map((r) => r.name))],
    disabled: row.disabled,
    status: !row.link ? "none" : live && !row.disabled ? "active" : "revoked",
    liveKeyId: live ? row.link!.key_id : null,
    fill: autofill(row),
  };
}

/** Who "Create links for everyone missing one" is for. Someone whose link was revoked is not: that was a decision. */
export const isMissingLink = (p: BrainPerson) => p.status === "none" && !p.disabled && !!p.userId;
