"use server";

import { accessProblem, autofill, COMPANIES, offeredDepartments, type Access, type Company } from "@/lib/brain/autofill";
import { createBrainKey, listBrainKeys, getBrainDepartments, revokeBrainKey, setBuiltInConfidential, updateBrainKey } from "@/lib/brain/client.server";
import { loadBrainPeople, markBrainLinkRevoked, saveBrainCompany, saveBrainLink, viewerCanManageBrain } from "@/lib/brain/data.server";

type Refused = { ok: false; message: string };
export type CreateResult = { ok: true; keyId: string; /** The full link. Shown once, never stored. */ url: string; access: Access } | Refused;
export type UpdateResult = { ok: true; access: Access } | Refused;
export type RevokeResult = { ok: true } | Refused;
export type CompanyResult = { ok: true } | Refused;

/** Only the known fields, so nothing else the page sends reaches the brain. */
const pick = (a: Access): Access => ({ role: a.role, company: a.company, departments: a.departments, writes: a.writes, stores: a.stores, hub: a.role === "leadership" || a.hub === true, confidential: a.confidential === true });
const refuse = (message: string): Refused => ({ ok: false, message });
const NOT_ALLOWED = refuse("Only Hub admins and leadership can manage Company Brain links.");
const NO_PEOPLE = refuse("The Hub could not read its people just now. Please try again in a minute.");

/**
 * Creates one person's link. Server Functions can be called directly, so everything is checked here: only the access comes
 * from the page; the name and L10 member name come from the database, and the departments are checked against the brain's.
 */
export async function createBrainLinkAction(personId: string, access: Access): Promise<CreateResult> {
  if (!(await viewerCanManageBrain())) return NOT_ALLOWED;
  if (typeof personId !== "string" || !personId) return refuse("Unknown person.");
  const [people, catalog] = await Promise.all([loadBrainPeople(), getBrainDepartments()]);
  if (!catalog.ok) return catalog;
  if (!people) return NO_PEOPLE;
  const person = people.find((p) => (p.user_id ?? p.woven_id) === personId);
  if (!person) return refuse("Unknown person.");
  if (person.disabled) return refuse(`${person.name} no longer has access to the Hub.`);

  const fill = autofill(person, catalog);
  const problem = accessProblem(access, fill, offeredDepartments(person.name, catalog, null));
  if (problem) return refuse(problem);

  if (person.link?.status === "active") {
    // Revoked in the brain itself: catch the Hub's record up, then make the new one.
    const keyId = person.link.key_id;
    const listed = await listBrainKeys();
    if (!listed.ok) return listed;
    if (listed.keys.some((k) => k.id === keyId && k.live)) return refuse(`${person.name} already has an active link. Revoke it first.`);
    if (!(await markBrainLinkRevoked(keyId))) return refuse("The Hub could not update the old link. Nothing was created.");
  }

  const created = await createBrainKey(person.name, pick(access), fill.hubMemberName);
  if (!created.ok) return created;
  if (!(await saveBrainLink(person, created.id))) {
    // Never leave a working key the Hub has no record of.
    const undone = await revokeBrainKey(created.id);
    return refuse(undone.ok ? "The Hub could not save the link, so it was cancelled. Please try again." : `The Hub could not save the link or cancel it. Revoke key ${created.id} in Company Brain.`);
  }
  // So the table says what the link was made with. The link is fine either way.
  if (person.user_id && access.company && access.company !== fill.company) await saveBrainCompany(person.user_id, access.company);
  return { ok: true, keyId: created.id, url: created.url, access: created.access };
}

/** Changes what a working link allows. The link itself stays the same. Only links the Hub created. */
export async function updateBrainLinkPermissionsAction(keyId: string, access: Access): Promise<UpdateResult> {
  if (!(await viewerCanManageBrain())) return NOT_ALLOWED;
  const [people, catalog, listed] = await Promise.all([loadBrainPeople(), getBrainDepartments(), listBrainKeys()]);
  if (!people) return NO_PEOPLE;
  if (!catalog.ok) return catalog;
  if (!listed.ok) return listed;
  const person = people.find((p) => p.link?.key_id === keyId && p.link.status === "active");
  const key = listed.keys.find((k) => k.id === keyId && k.live && !k.builtIn);
  if (!person || !key) return refuse("That link is not active. Refresh the page.");
  if (person.disabled) return refuse(`${person.name} no longer has access to the Hub. Revoke the link instead.`);
  const fill = autofill(person, catalog);
  const problem = accessProblem(access, fill, offeredDepartments(person.name, catalog, key.access));
  if (problem) return refuse(problem);
  const res = await updateBrainKey(key, pick(access), fill.hubMemberName);
  if (res.ok && person.user_id && access.company && access.company !== fill.company) await saveBrainCompany(person.user_id, access.company);
  return res;
}

/** Turns confidential notes on or off for one of the brain's built-in keys. Nothing else about them can be changed here. */
export async function setBuiltInConfidentialAction(keyId: string, confidential: boolean): Promise<{ ok: true } | Refused> {
  if (!(await viewerCanManageBrain())) return NOT_ALLOWED;
  if (typeof confidential !== "boolean") return refuse("Choose yes or no.");
  const listed = await listBrainKeys();
  if (!listed.ok) return listed;
  if (!listed.keys.some((k) => k.id === keyId && k.builtIn)) return refuse("That is not a built-in key. Refresh the page.");
  return setBuiltInConfidential(keyId, confidential);
}

/** Sets a person's company for their next link. A link they already have keeps the one it was made with. */
export async function setBrainCompanyAction(userId: string, company: Company): Promise<CompanyResult> {
  if (!(await viewerCanManageBrain())) return NOT_ALLOWED;
  if (typeof userId !== "string" || !userId || !COMPANIES.includes(company)) return refuse("Choose a company.");
  return (await saveBrainCompany(userId, company)) ? { ok: true } : refuse("The Hub could not save the company. Please try again.");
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
