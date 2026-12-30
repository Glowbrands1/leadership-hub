import { describe, expect, it } from "vitest";
import { FULL_NAMES, MEETING_CATALOG, MEETING_KEYS, MEMBERS } from "@/lib/meetings/config";
import { linkCovers, autofill, hubRoleLabel, type HubPerson } from "./autofill";
import { isMissingLink, toBrainPerson, type BrainPersonRow } from "./people";

/** A person as the database returns them, on the L10s config.ts lists them on. */
const person = (name: string, roles: string[] = []): HubPerson => ({
  name,
  roles,
  rooms: MEETING_KEYS.filter((k) => MEMBERS[k].some((n) => (FULL_NAMES[n] ?? n) === name)).map((k) => ({ key: k, name: MEETING_CATALOG[k].name, member: name })),
});

describe("auto-fill: role", () => {
  it.each([
    ["Curt Bowen", "leadership"], ["Marissa Lempka", "leadership"], ["Madeline Patterson", "leadership"],
    ["Sarah Cotton", "manager"], ["Shelley Harrison", "manager"], ["Crystal Robinson", "manager"], ["Amber Krueger", "manager"], // DMs
    ["Andrea Roe", "manager"], ["Erika Smith", "manager"], // GMs
    ["Kivryn Belville", "manager"], ["Veronica Farris", "manager"], // SDs
    ["Kateryna Wiggam", "staff"], ["Grace Heusinkvelt", "staff"], ["Aliza Bourne", "staff"], // assistants
    ["Colene Schildt", "staff"], ["DJ Wade", "staff"], ["Cory Frasier", "staff"], ["Paulyne Camacho", "staff"], ["Someone New", "staff"],
  ])("%s is %s", (name, role) => expect(autofill(person(name)).role).toBe(role));

  it("a Hub admin is not leadership in the brain unless they are one of the three", () => {
    expect(autofill(person("Jamie Mason", ["hub_admin"])).role).toBe("staff");
  });
});

describe("auto-fill: brand", () => {
  it.each([
    ["Sarah Cotton", "stc"], ["Kivryn Belville", "stc"], ["Madeline Patterson", "stc"],
    ["Crystal Robinson", "bcs"], ["Andrea Roe", "bcs"],
  ])("%s is %s", (name, brand) => expect(autofill(person(name)).company).toBe(brand));

  it.each(["Curt Bowen", "Marissa Lempka", "Cory Frasier", "Paulyne Camacho", "Someone New"])("%s is company-wide or unknown: left to choose", (name) =>
    expect(autofill(person(name)).company).toBeNull());

  it("roles in both brands are left to choose", () => {
    expect(autofill({ name: "X", roles: ["meeting_bcs_dm", "meeting_stc_dm"], rooms: [] }).company).toBeNull();
    expect(autofill({ name: "X", roles: ["meeting_stc_dm"], rooms: [] }).company).toBe("stc");
  });
});

describe("auto-fill: L10 access and member name", () => {
  it("sends the name exactly as the member list writes it, not as the account does", () => {
    const fill = autofill({ name: "tess  manager", roles: [], rooms: [{ key: "stc-dm", name: "STC DM L10", member: "Tess Manager" }] });
    expect(fill).toMatchObject({ hubAccess: true, hubMemberName: "Tess Manager" });
  });
  it("no room: no Hub access, even for a Hub admin", () => {
    expect(autofill({ name: "Jamie Mason", roles: ["hub_admin"], rooms: [] })).toMatchObject({ hubAccess: false, hubMemberName: "" });
  });
});

describe("link status", () => {
  const row = (change: Partial<BrainPersonRow>): BrainPersonRow => ({ user_id: "u", name: "A", roles: ["meeting_stc_dm"], rooms: [], disabled: false, link: null, ...change });
  const link = { key_id: "k", status: "active" as const, created_at: "" };
  it("none, active, revoked", () => {
    expect(toBrainPerson(row({}), null)).toMatchObject({ status: "none", liveKeyId: null });
    expect(toBrainPerson(row({ link }), new Set(["k"]))).toMatchObject({ status: "active", liveKeyId: "k" });
    expect(toBrainPerson(row({ link: { ...link, status: "revoked" } }), new Set(["k"]))).toMatchObject({ status: "revoked", liveKeyId: null });
  });
  it("revoked in the brain itself shows as revoked; a brain that cannot be asked leaves the Hub's record", () => {
    expect(toBrainPerson(row({ link }), new Set())).toMatchObject({ status: "revoked", liveKeyId: null });
    expect(toBrainPerson(row({ link }), null).status).toBe("active");
  });
  it("a disabled person shows as revoked and can still be revoked", () => {
    expect(toBrainPerson(row({ link, disabled: true }), new Set(["k"]))).toMatchObject({ status: "revoked", liveKeyId: "k" });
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
