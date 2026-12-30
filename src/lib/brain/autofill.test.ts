import { describe, expect, it } from "vitest";
import { FULL_NAMES, MEETING_CATALOG, MEETING_KEYS, MEMBERS } from "@/lib/meetings/config";
import { accessProblem, autofill, hubRoleLabel, jobTitle, linkCovers, needsBrand, type Access, type Catalog, type Company, type HubPerson, type Kind } from "./autofill";
import { isMissingLink, toBrainPerson, type BrainPersonRow } from "./people";

/** A person as the database returns them, on the L10s config.ts lists them on. */
const person = (name: string, roles: string[] = []): HubPerson => ({
  name,
  roles,
  rooms: MEETING_KEYS.filter((k) => MEMBERS[k].some((n) => (FULL_NAMES[n] ?? n) === name)).map((k) => ({ key: k, name: MEETING_CATALOG[k].name, member: name })),
});

/** As the brain lists them (its src/lib/departments.ts). */
const catalog: Catalog = {
  departments: ["Leadership", "People-HR", "Ops-Sun-Tan-City", "Ops-Buff-City-Soap", "Finance-Accounting", "Marketing", "Training-AI", "SOPs", "Team-Skills", "Maintenance", "Curt", "Marissa", "Maddie"],
  private: ["Curt", "Marissa", "Maddie"],
  rooms: { "bcs-dm": "Ops-Buff-City-Soap", "stc-dm": "Ops-Sun-Tan-City", maintenance: "Maintenance", hr: "People-HR" },
};
const shared = catalog.departments.slice(0, 10);
const fillOf = (name: string, company?: Company) => autofill({ ...person(name), company }, catalog);

describe("suggested access", () => {
  it.each([
    ["Curt Bowen", "Curt"], ["Marissa Lempka", "Marissa"], ["Madeline Patterson", "Maddie"], ["Paulyne Camacho", null], ["Pau Co", null],
  ])("%s: Leadership, everything but the other leaders' own folders", (name, own) =>
    expect(fillOf(name)).toMatchObject({ role: "leadership", company: "both", departments: own ? [...shared, own] : shared, hub: true, confidential: true, home: "Leadership" }));

  it("Human Resources: Manager, confidential, without Leadership or Ops", () =>
    expect(fillOf("Colene Schildt")).toMatchObject({ role: "manager", company: null, departments: ["People-HR", "Training-AI", "SOPs"], hub: true, confidential: true, home: "People-HR" }));

  it.each([["Sarah Cotton", "stc", "Ops-Sun-Tan-City"], ["Shelley Harrison", "stc", "Ops-Sun-Tan-City"], ["Crystal Robinson", "bcs", "Ops-Buff-City-Soap"]])("%s, a DM: Manager for their brand", (name, company, ops) =>
    expect(fillOf(name)).toMatchObject({ role: "manager", company, departments: [ops, "Marketing", "Training-AI", "SOPs", "Maintenance"], hub: true, confidential: false, home: ops }));

  it.each([
    ["Andrea Roe", "bcs", "Ops-Buff-City-Soap"], ["Aliza Bourne", "bcs", "Ops-Buff-City-Soap"], // GM, AGM
    ["Kivryn Belville", "stc", "Ops-Sun-Tan-City"], ["Kateryna Wiggam", "stc", "Ops-Sun-Tan-City"], // SD, ASD
  ])("%s, a store leader: Staff for their brand", (name, company, ops) =>
    expect(fillOf(name)).toMatchObject({ role: "staff", company, departments: [ops, "Training-AI", "SOPs"], hub: true, confidential: false }));

  it.each(["Cory Frasier", "Matt Skaggs"])("%s, maintenance: Manager", (name) =>
    expect(autofill({ name, roles: [], rooms: [{ key: "maintenance", name: "Maintenance L10", member: name }] }, catalog)).toMatchObject({ role: "manager", departments: ["Training-AI", "SOPs", "Maintenance"], hub: true, confidential: false, home: "Maintenance" }));

  it("anyone else is Staff, Hub admin or not", () => {
    expect(autofill(person("Jamie Mason", ["hub_admin"]), catalog)).toMatchObject({ role: "staff", hub: false, confidential: false, home: "Other" });
    expect(fillOf("Tiffany Adkins").home).toBe("Finance-Accounting");
  });

  it("needs a brand: none known, or both for Staff", () => {
    expect(needsBrand(fillOf("Colene Schildt"))).toBe(true);
    expect(needsBrand(fillOf("Colene Schildt", "both"))).toBe(false);
    expect(needsBrand(fillOf("Andrea Roe", "both"))).toBe(true);
    expect(autofill({ name: "X", roles: ["meeting_bcs_dm", "meeting_stc_dm"], rooms: [] }).company).toBeNull();
    expect(autofill({ name: "X", roles: ["meeting_stc_dm"], rooms: [] }).company).toBe("stc");
  });
});

it("access that cannot be given says why", () => {
  const ok: Access = { role: "staff", company: "stc", departments: ["SOPs"], writes: [], stores: ["0309"], hub: true, confidential: false };
  const why = (change: object, fill = { kind: "store" as Kind, hubMemberName: "A" }) => accessProblem({ ...ok, ...change }, fill, catalog.departments);
  expect(why({})).toBeNull();
  expect(why({ role: "owner" })).toMatch(/access level/);
  expect(why({ company: null })).toMatch(/brand/);
  expect(why({ company: "both" })).toMatch(/one brand/);
  // The brain reads "no departments" as "all of them" for a manager.
  expect(why({ departments: [] })).toMatch(/at least one/);
  expect(why({ departments: ["Secret"] })).toMatch(/not in Company Brain/);
  expect(why({}, { kind: "store", hubMemberName: "" })).toMatch(/no L10 room/);
  expect(why({ confidential: true })).toMatch(/leadership and HR/);
  expect(why({ confidential: true }, { kind: "hr", hubMemberName: "A" })).toBeNull();
  expect(why({ role: "manager", company: "both" })).toMatch(/both Ops departments/);
  expect(why({ confidential: true, role: "leadership", company: "both", departments: ["Ops-Sun-Tan-City", "Ops-Buff-City-Soap"], stores: [] })).toBeNull();
  expect(why({ writes: ["Secret"] })).toMatch(/not in Company Brain/);
  expect(why({ stores: [] })).toMatch(/Choose their store/);
  expect(why({ stores: [] }, { kind: "other", hubMemberName: "A" })).toBeNull();
  expect(why({ stores: ["66"] })).toMatch(/not in the brand/);
  expect(why({ role: "manager" }, { kind: "dm", hubMemberName: "A" })).toMatch(/every store/);
});

describe("auto-fill: L10 access and member name", () => {
  it("sends the name exactly as the member list writes it, not as the account does", () => {
    const fill = autofill({ name: "tess  manager", roles: [], rooms: [{ key: "stc-dm", name: "STC DM L10", member: "Tess Manager" }] });
    expect(fill).toMatchObject({ hub: true, hubMemberName: "Tess Manager" });
  });
  it("no room: no Hub access, even for a Hub admin", () => {
    expect(autofill({ name: "Jamie Mason", roles: ["hub_admin"], rooms: [] })).toMatchObject({ hub: false, hubMemberName: "" });
  });
});

describe("link status", () => {
  const row = (change: Partial<BrainPersonRow>): BrainPersonRow => ({ user_id: "u", name: "A", roles: ["meeting_stc_dm"], rooms: [], disabled: false, link: null, ...change });
  const access: Access = { role: "staff", company: "stc", departments: ["SOPs"], writes: [], stores: [], hub: false, confidential: false };
  const link = { key_id: "k", status: "active" as const, created_at: "" };
  it("none, active, revoked", () => {
    expect(toBrainPerson(row({}), null)).toMatchObject({ status: "none", liveKeyId: null });
    expect(toBrainPerson(row({ link }), new Map([["k", access]]))).toMatchObject({ status: "active", liveKeyId: "k", current: access });
    expect(toBrainPerson(row({ link: { ...link, status: "revoked" } }), new Map([["k", access]]))).toMatchObject({ status: "revoked", liveKeyId: null });
  });
  it("revoked in the brain itself shows as revoked; a brain that cannot be asked leaves the Hub's record", () => {
    expect(toBrainPerson(row({ link }), new Map())).toMatchObject({ status: "revoked", liveKeyId: null });
    expect(toBrainPerson(row({ link }), null).status).toBe("active");
  });
  it("a disabled person shows as revoked and can still be revoked", () => {
    expect(toBrainPerson(row({ link, disabled: true }), new Map([["k", access]]))).toMatchObject({ status: "revoked", liveKeyId: "k" });
  });
  it("missing one: enabled people never given a link", () => {
    expect(isMissingLink(toBrainPerson(row({}), null))).toBe(true);
    expect(isMissingLink(toBrainPerson(row({ disabled: true }), null))).toBe(false);
    expect(isMissingLink(toBrainPerson(row({ link: { ...link, status: "revoked" } }), null))).toBe(false);
  });
});

it("Hub role labels", () => {
  expect([["hub_admin"], ["meeting_leadership"], ["meeting_maintenance", "salon_viewer"], ["meeting_hr"], []].map(hubRoleLabel)).toEqual(["Hub admin", "Leadership", "Salon Details", "L10 meetings", "No access"]);
});

it("a company set on the page wins over the worked-out one, and only a Staff link cannot be for both", () => {
  expect(autofill({ name: "X", roles: ["meeting_stc_dm"], rooms: [], company: "both" }).company).toBe("both");
  expect(autofill({ name: "X", roles: ["meeting_stc_dm"], rooms: [], company: null }).company).toBe("stc");
  expect([linkCovers("staff", "both"), linkCovers("staff", "bcs"), linkCovers("manager", "both")]).toEqual([false, true, true]);
});

it.each([
  ["salon_director", "Salon Director", "staff"],
  ["location_manager", "General Manager", "staff"],
  ["district_manager", "District Manager", "manager"],
  ["assistant_salon_director", "Assistant Salon Director", "staff"],
  ["assistant_manager", "Assistant General Manager", "staff"],
  [null, null, "staff"],
])("someone new whose app role is %s is %s, a %s", (app_role, title, role) => {
  const nia = { name: "Nia New", roles: [], rooms: [], app_role, company: "stc" as const };
  expect(jobTitle(nia)).toBe(title);
  expect(autofill(nia)).toMatchObject({ role, company: "stc", hub: false, hubMemberName: "" });
});
