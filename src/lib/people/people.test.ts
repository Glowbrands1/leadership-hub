import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HUB_USERS_HEADERS, HUB_USERS_SHARED_VECTOR, signHubUsersRequest, verifyHubUsersRequest } from "./app-users-signature";
import { FIXTURE_APPS, FIXTURE_HUB } from "./fixture";
import { hubAccessSummary, isOff, mergePeople, opensWholeHub, peoplePageOn, rolesAfter, type AppAccount, type HubAccount, type SaveInput } from "./types";

/** The People page (Madeline, 28 Dec 2026: one page to add, edit and remove users across the three sites). Synthetic people. */
vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({ calls: [] as unknown[][], errors: {} as Record<string, string>, list: null as unknown, auth: [] as unknown[][], authFails: new Set<string>() }));
vi.mock("@/lib/salon/supabase.server", () => ({
  supabaseConfig: () => ({ url: "https://hub.example", key: "k" }),
  createRequestClient: async () => ({
    rpc: async (fn: string, args?: unknown) => {
      if (fn === "people_list") return db.list ? { data: db.list, error: null } : { data: null, error: { code: "42501" } };
      db.calls.push([fn, args]);
      return { data: null, error: db.errors[fn] ? { code: db.errors[fn] } : null };
    },
  }),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => {
    const call = (name: string) => async (...args: unknown[]) => {
      db.auth.push([name, ...args]);
      return db.authFails.has(name) ? { data: { user: null }, error: { code: "x" } } : { data: { user: { id: NEW } }, error: null };
    };
    return { auth: { admin: { createUser: call("createUser"), updateUserById: call("updateUserById"), deleteUser: call("deleteUser") } } };
  },
}));
import { resetHubPasswordAction, savePersonAction } from "@/app/people/actions";

const NEW = "00000000-0000-4000-8000-0000000000ff";
const DANA = "00000000-0000-4000-8000-000000000002";
const GIL = "00000000-0000-4000-8000-000000000004";
const APP_ID = "10000000-0000-4000-8000-000000000002";
const SCOPE = { level: "district", primaryAreaId: "dist-north", alsoCoversAreaIds: [] };
const hubPart = (over: Partial<NonNullable<SaveInput["hub"]>> = {}) => ({ id: DANA, on: true, roles: ["salon_viewer"], meetings: { "stc-dm": "none" as const }, emails: [], ...over });
const base: SaveInput = { name: "Dana District", email: "dana.district@example.com", hub: null, sunny: null, bubbles: null };

let sent: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
beforeEach(() => {
  Object.assign(db, { calls: [], errors: {}, list: FIXTURE_HUB, auth: [], authFails: new Set() });
  sent = [];
  vi.stubEnv("PEOPLE_PAGE", "on");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://hub.example");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_SECRET_KEY", "service");
  vi.stubEnv("HUB_USERS_SECRET_ASK_SUNNY", "s".repeat(40));
  vi.stubEnv("HUB_USERS_SECRET_ASK_BUBBLES", "b".repeat(40));
  vi.stubGlobal("fetch", async (url: URL, init: { body: string; headers: Record<string, string> }) => {
    sent.push({ url: String(url), body: JSON.parse(init.body), headers: init.headers });
    return new Response(JSON.stringify({ user: {} }), { status: 200 });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("one list", () => {
  const hub = (id: string, email: string, emails: string[] = []): HubAccount => ({ id, email, name: id, emails, disabled: false, signedIn: true, roles: [], held: [], meetings: {} });
  const app = (email: string, displayName = email): AppAccount => ({ id: email, email, displayName, role: "admin", status: "active", scope: SCOPE });

  it("one row per person, matched by any of their emails, and people only in an app get their own", () => {
    const rows = mergePeople([hub("Mia", "mia@one.example", ["Mia@two.example"]), hub("Ned", "ned@one.example")], {
      sunny: [app("MIA@two.example"), app("ned@one.example")],
      bubbles: [app("mia@one.example"), app("only@two.example", "Only Here")],
    });
    expect(rows.map((r) => [r.name, r.sunny?.email, r.bubbles?.email])).toEqual([
      ["Mia", "MIA@two.example", "mia@one.example"],
      ["Ned", "ned@one.example", undefined],
      ["Only Here", undefined, "only@two.example"],
    ]);
  });

  it("never hides a second account, and the sign-in email's account wins the row", () => {
    const rows = mergePeople([hub("Mia", "mia@one.example", ["mia@two.example"])], { sunny: [app("mia@two.example", "Mia"), app("mia@one.example", "Mia")] });
    expect(rows.map((r) => r.sunny?.email).sort()).toEqual(["mia@one.example", "mia@two.example"]);
    expect(rows.find((r) => r.hub)?.sunny?.email).toBe("mia@one.example");
    expect(rows.every((r) => r.sameName)).toBe(true);
  });

  it("someone is off only when every account is", () => {
    const people = mergePeople(FIXTURE_HUB.people, { sunny: FIXTURE_APPS.sunny.ok ? FIXTURE_APPS.sunny.directory.users : [] });
    expect(people.filter(isOff).map((p) => p.name)).toEqual(["Gil Gone"]);
  });
});

describe("what a set of roles opens is said before saving", () => {
  it("one extra role lifts a limited person to the whole menu, and the page says so", () => {
    expect(hubAccessSummary([])).toBe("No access to the Hub.");
    expect(hubAccessSummary(["salon_viewer"])).toContain("Only Salon Details");
    expect(hubAccessSummary(["meeting_stc_dm"])).toContain("Only their meetings");
    expect(hubAccessSummary(["salon_viewer", "meeting_stc_dm"])).toContain("Financials");
    expect(opensWholeHub(["salon_viewer"], ["salon_viewer", "meeting_stc_dm"])).toBe(true);
    expect(opensWholeHub(["salon_viewer"], ["salon_viewer", "meeting_maintenance"])).toBe(false);
    expect(opensWholeHub([], ["meeting_stc_dm"])).toBe(false);
  });
  it("counts the meetings being added and taken away", () => {
    expect(rolesAfter(["salon_viewer", "meeting_stc_dm"], ["salon_viewer"], { "stc-dm": "none", maintenance: "attends" }, FIXTURE_HUB.meetings).sort()).toEqual(["meeting_maintenance", "salon_viewer"]);
  });
  it("the page exists only with PEOPLE_PAGE=on", () => {
    expect([peoplePageOn({}), peoplePageOn({ PEOPLE_PAGE: "true" }), peoplePageOn({ PEOPLE_PAGE: "on" })]).toEqual([false, false, true]);
  });
});

describe("saving", () => {
  it("does nothing for anyone the database does not confirm as a hub admin, or while the page is off", async () => {
    db.list = null;
    expect((await savePersonAction({ ...base, hub: hubPart() })).lines[0].ok).toBe(false);
    expect((await resetHubPasswordAction(DANA)).lines[0].ok).toBe(false);
    db.list = FIXTURE_HUB;
    vi.stubEnv("PEOPLE_PAGE", "");
    expect((await savePersonAction({ ...base, hub: hubPart(), sunny: { id: APP_ID, on: false, wasOff: false, role: "x", scope: SCOPE } })).lines[0].ok).toBe(false);
    expect([db.calls, db.auth, sent]).toEqual([[], [], []]);
  });

  it("changes each app through its own checks, as the signed-in admin, and one failing does not stop the others", async () => {
    db.errors.people_save = "PE004";
    const res = await savePersonAction({ ...base, hub: hubPart(), sunny: { id: APP_ID, on: true, wasOff: false, role: "district_manager", scope: SCOPE }, bubbles: { id: null, on: true, wasOff: false, role: "employee", scope: SCOPE } });
    expect(res.lines.map((l) => [l.app, l.ok])).toEqual([["hub", false], ["sunny", true], ["bubbles", true]]);
    expect(res.lines[0].message).toBe("A meeting needs at least one person on it.");
    expect(db.calls).toEqual([["people_save", { p_user: DANA, p_name: "Dana District", p_roles: ["salon_viewer"], p_meetings: { "stc-dm": "none" }, p_emails: [] }]]);
    const bySite = Object.fromEntries(sent.map((s) => [s.body.action as string, s]));
    // Never "active" for someone who was not off: an invited person stays invited.
    expect(bySite.update.body).toMatchObject({ actor: ["ada.admin@example.com", "ada@other.example"], id: APP_ID, changes: { displayName: "Dana District", role: "district_manager", scope: SCOPE } });
    expect(bySite.update.body.changes).not.toHaveProperty("status");
    expect(bySite.invite.body).toMatchObject({ user: { email: "dana.district@example.com", role: "employee" } });
    const text = JSON.stringify(bySite.update.body);
    expect(verifyHubUsersRequest({ secret: "s".repeat(40), caller: bySite.update.headers[HUB_USERS_HEADERS.caller], timestamp: bySite.update.headers[HUB_USERS_HEADERS.timestamp], signature: bySite.update.headers[HUB_USERS_HEADERS.signature], body: text, now: Date.now() })).toBe(true);
  });

  it("adds a Hub login with a temporary password, and takes it back when the roles could not be saved", async () => {
    const add: SaveInput = { ...base, name: "New Person", email: "new@example.com", hub: hubPart({ id: null, meetings: {} }) };
    const res = await savePersonAction(add);
    expect(res.password).toMatch(/^[a-zA-Z2-9]{4}(-[a-zA-Z2-9]{4}){3}$/);
    expect(db.auth[0]).toEqual(["createUser", { email: "new@example.com", password: res.password, email_confirm: true, user_metadata: { full_name: "New Person" } }]);
    db.errors.people_save = "PE002";
    db.auth = [];
    const failed = await savePersonAction(add);
    expect(failed).toEqual({ lines: [{ app: "hub", ok: false, message: "Someone else in the Hub already has this name." }] });
    expect(db.auth.at(-1)).toEqual(["deleteUser", NEW]);
  });

  it("never makes a second Hub login for an address someone already has", async () => {
    const res = await savePersonAction({ ...base, name: "Ada Again", email: "Ada@Other.example", hub: hubPart({ id: null }) });
    expect(res.lines[0].ok).toBe(false);
    expect(db.auth).toEqual([]);
  });

  it("turns someone off everywhere: Hub access first, then the sign-in block, and it deletes nothing", async () => {
    const res = await savePersonAction({ ...base, hub: hubPart({ on: false }), sunny: { id: APP_ID, on: false, wasOff: false, role: "x", scope: SCOPE } });
    expect(res.lines.every((l) => l.ok)).toBe(true);
    expect(db.calls).toEqual([["people_set_disabled", { p_user: DANA, p_disabled: true }]]);
    expect(db.auth).toEqual([["updateUserById", DANA, { ban_duration: "876000h" }]]);
    expect(sent.map((s) => s.body.changes)).toEqual([{ status: "disabled" }]);
    db.authFails.add("updateUserById");
    expect((await savePersonAction({ ...base, hub: hubPart({ on: false }) })).lines[0]).toMatchObject({ ok: false, message: expect.stringContaining("access is off") });
  });

  it("turns someone back on with what they had", async () => {
    await savePersonAction({ ...base, email: "gil.gone@example.com", name: "Gil Gone", hub: hubPart({ id: GIL }), sunny: { id: APP_ID, on: true, wasOff: true, role: "employee", scope: SCOPE } });
    expect(db.calls).toEqual([["people_set_disabled", { p_user: GIL, p_disabled: false }]]);
    expect(db.auth).toEqual([["updateUserById", GIL, { ban_duration: "none" }]]);
    expect(sent[0].body.changes).toMatchObject({ status: "active" });
  });

  it("a new temporary password is recorded before it is set", async () => {
    db.errors.people_note_password = "PE001";
    expect((await resetHubPasswordAction(DANA)).password).toBeUndefined();
    expect(db.auth).toEqual([]);
    db.errors = {};
    expect((await resetHubPasswordAction(DANA)).password).toBeTruthy();
  });

  it("an app that is not connected says so, and is not called", async () => {
    vi.stubEnv("HUB_USERS_SECRET_ASK_SUNNY", "");
    const res = await savePersonAction({ ...base, sunny: { id: APP_ID, on: false, wasOff: false, role: "x", scope: SCOPE } });
    expect(res.lines).toEqual([{ app: "sunny", ok: false, message: "Ask Sunny is not connected to this page yet." }]);
    expect(sent).toEqual([]);
  });
});

describe("keys", () => {
  it("signs the same way as both apps", () => {
    const v = HUB_USERS_SHARED_VECTOR;
    expect(signHubUsersRequest(v.secret, v.caller, v.timestamp, v.body)).toBe(v.signature);
  });
  it("the server key reaches Supabase Auth's admin calls only: never a table, a function, Storage or the list of accounts", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/people/auth-admin.server.ts"), "utf8");
    expect(src.match(/createClient\(/g)).toHaveLength(1);
    expect(src).toMatch(/\}\)\.auth\.admin;/);
    expect([...src.matchAll(/admin\.(\w+)\(/g)].map((m) => m[1]).sort()).toEqual(["createUser", "deleteUser", "updateUserById", "updateUserById"]);
    expect(src).not.toMatch(/console\./);
  });
});
