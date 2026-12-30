"use server";

import { autofill, BRAIN_ROLES, OPS_BRANDS, type BrainRole, type OpsBrand } from "@/lib/brain/autofill";
import { createBrainKey, listBrainKeys, revokeBrainKey } from "@/lib/brain/client.server";
import { loadBrainPeople, markBrainLinkRevoked, saveBrainLink, viewerCanManageBrain } from "@/lib/brain/data.server";

type Refused = { ok: false; message: string };
export type CreateResult = { ok: true; keyId: string; /** The full link. Shown once, never stored. */ url: string } | Refused;
export type RevokeResult = { ok: true } | Refused;

const refuse = (message: string): Refused => ({ ok: false, message });
const NOT_ALLOWED = refuse("Only Hub admins and leadership can manage Company Brain links.");
const NO_PEOPLE = refuse("The Hub could not read its people just now. Please try again in a minute.");

/**
 * Creates one person's link. Server Functions can be called directly, so everything is checked here: only the role and
 * brand come from the page; the name, L10 access and member name come from the database.
 */
export async function createBrainLinkAction(userId: string, role: BrainRole, opsBrand: OpsBrand): Promise<CreateResult> {
  if (!(await viewerCanManageBrain())) return NOT_ALLOWED;
  if (typeof userId !== "string" || !userId) return refuse("Unknown person.");
  if (!BRAIN_ROLES.includes(role) || !OPS_BRANDS.includes(opsBrand)) return refuse("Choose a role and a brand.");
  const people = await loadBrainPeople();
  if (!people) return NO_PEOPLE;
  const person = people.find((p) => p.user_id === userId);
  if (!person) return refuse("Unknown person.");
  if (person.disabled) return refuse(`${person.name} no longer has access to the Hub.`);

  if (person.link?.status === "active") {
    // Revoked in the brain itself: catch the Hub's record up, then make the new one.
    const keyId = person.link.key_id;
    const listed = await listBrainKeys();
    if (!listed.ok) return listed;
    if (listed.keys.some((k) => k.id === keyId && k.live)) return refuse(`${person.name} already has an active link. Revoke it first.`);
    if (!(await markBrainLinkRevoked(keyId))) return refuse("The Hub could not update the old link. Nothing was created.");
  }

  const { hubAccess, hubMemberName } = autofill(person);
  const created = await createBrainKey({ name: person.name, role, opsBrand, hubAccess, hubMemberName });
  if (!created.ok) return created;
  if (!(await saveBrainLink(userId, person.name, created.id))) {
    // Never leave a working key the Hub has no record of.
    const undone = await revokeBrainKey(created.id);
    return refuse(undone.ok ? "The Hub could not save the link, so it was cancelled. Please try again." : `The Hub could not save the link or cancel it. Revoke key ${created.id} in Company Brain.`);
  }
  return { ok: true, keyId: created.id, url: created.url };
}

/** Revokes a link the Hub created, in the brain first and then in the Hub's record. */
export async function revokeBrainLinkAction(keyId: string): Promise<RevokeResult> {
  if (!(await viewerCanManageBrain())) return NOT_ALLOWED;
  const people = await loadBrainPeople();
  if (!people) return NO_PEOPLE;
  if (typeof keyId !== "string" || !people.some((p) => p.link?.key_id === keyId && p.link.status === "active")) return refuse("That link is not active. Refresh the page.");
  const revoked = await revokeBrainKey(keyId);
  if (!revoked.ok) return revoked;
  if (!(await markBrainLinkRevoked(keyId))) return refuse("The link no longer works, but the Hub could not record it. Refresh the page.");
  return { ok: true };
}
