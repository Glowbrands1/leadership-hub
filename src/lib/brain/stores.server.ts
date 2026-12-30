import "server-only";

import { createHash } from "node:crypto";
import { loadPeople } from "@/lib/people/data.server";
import { APP_IDS, APP_NAMES, type AppScope, type HubAccount } from "@/lib/people/types";
import { STORES, type OpsBrand } from "./autofill";
import type { BrainPersonRow } from "./people";

const BRAND = { sunny: "stc", bubbles: "bcs" } as const satisfies Record<(typeof APP_IDS)[number], OpsBrand>;
const norm = (email: string) => email.trim().toLowerCase();

/** The stores an app account is for: "loc-0309" there is 0309 here. A district or the whole company is no store. */
export function storeCodes(brand: OpsBrand, { primaryAreaId, alsoCoversAreaIds }: Pick<AppScope, "primaryAreaId" | "alsoCoversAreaIds">): string[] {
  const codes = [primaryAreaId, ...alsoCoversAreaIds].map((id) => id?.replace(/^loc-/, ""));
  return STORES[brand].map((s) => s.code).filter((code) => codes.includes(code));
}

/** Matched by email only. The id of someone new from Woven is the md5 of theirs (app.brain_woven_people()). */
export function withStores(rows: BrainPersonRow[], hub: readonly Pick<HubAccount, "id" | "email" | "emails">[], stores: ReadonlyMap<string, readonly string[]>): BrainPersonRow[] {
  const emails = new Map(hub.map((h) => [h.id, [h.email, ...h.emails].map(norm)]));
  const byWovenId = new Map([...stores.keys()].map((email) => [createHash("md5").update(email).digest("hex"), email]));
  return rows.map((row) => {
    const woven = row.woven_id && byWovenId.get(row.woven_id);
    const own = row.user_id ? (emails.get(row.user_id) ?? []) : woven ? [woven] : [];
    return { ...row, assigned: [...new Set(own.flatMap((e) => stores.get(e) ?? []))] };
  });
}

/**
 * The people with the stores of their Ask Sunny and Ask Bubbles accounts, read the way the People page does, as the
 * signed-in person. That is for Hub admins only; for others, or while an app cannot be read, `missing` says which stores
 * have to be chosen by hand.
 */
export async function assignStores(rows: BrainPersonRow[]): Promise<{ rows: BrainPersonRow[]; missing: string | null }> {
  const res = await loadPeople().catch(() => null);
  if (!res?.ok) {
    return { rows, missing: res?.reason === "forbidden" ? "Stores are filled in only for Hub admins. Choose them yourself when you create a link." : "Assigned stores could not be read just now. Choose them yourself when you create a link." };
  }
  const { hub, apps } = res.data;
  const stores = new Map<string, string[]>();
  for (const app of APP_IDS) {
    const answer = apps[app];
    if (!answer.ok) continue;
    for (const user of answer.directory.users) {
      if (user.status !== "disabled") stores.set(norm(user.email), [...(stores.get(norm(user.email)) ?? []), ...storeCodes(BRAND[app], user.scope)]);
    }
  }
  const unread = APP_IDS.filter((app) => !apps[app].ok).map((app) => APP_NAMES[app]);
  return { rows: withStores(rows, hub.people, stores), missing: unread.length ? `Assigned stores could not be read from ${unread.join(" or ")}. Choose them yourself when you create a link.` : null };
}
