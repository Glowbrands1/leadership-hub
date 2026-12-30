import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ roles: [] as unknown, people: [] as unknown[], rpc: vi.fn(), fetch: vi.fn(), departments: (): Response => new Response() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/salon/supabase.server", () => ({ supabaseConfig: () => ({ url: "x", key: "k" }), createRequestClient: async () => ({ rpc: s.rpc }) }));
import type { Access, BrainRole, Company } from "@/lib/brain/autofill";
import { getBrainDepartments } from "@/lib/brain/client.server";
import { createBrainLinkAction, revokeBrainLinkAction, setBrainCompanyAction, setBuiltInConfidentialAction, updateBrainLinkPermissionsAction } from "./actions";

const SECRET = "leadership-key-value";
const tess = { user_id: "u1", name: "Tess M", roles: ["meeting_stc_dm"], rooms: [{ key: "stc-dm", name: "STC DM L10", member: "Tess Manager" }], disabled: false, link: null as unknown };
/** The brain's answer to "departments" is given by itself; s.fetch answers everything else. */
const catalog = { departments: ["Leadership", "Ops-Sun-Tan-City", "Ops-Buff-City-Soap", "SOPs", "Training-AI"], privateDepartments: [], roomDepartment: { "stc-dm": "Ops-Sun-Tan-City" } };
const access = (role: BrainRole, company: Company | null, change: Partial<Access> = {}): Access => {
  const departments = change.departments ?? (company === "both" ? ["Ops-Sun-Tan-City", "Ops-Buff-City-Soap"] : ["SOPs"]);
  return { role, company, departments, writes: role === "staff" ? [] : departments.filter((d) => d !== "Leadership"), stores: [], hub: false, confidential: false, ...change };
};
const saved: Record<string, { data: unknown; error: unknown }> = {};
const brain = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const sent = () => s.fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
const calls = (fn: string) => s.rpc.mock.calls.filter(([name]) => name === fn);

beforeEach(() => {
  vi.stubEnv("SALON_DATA_SOURCE", "supabase");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://x.supabase.co");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY", "k");
  vi.stubEnv("BRAIN_URL", "https://brain.test/");
  vi.stubEnv("BRAIN_LEADERSHIP_KEY", SECRET);
  s.departments = () => brain(catalog);
  s.fetch.mockReset();
  vi.stubGlobal("fetch", (url: string, init: { body: string }) => (JSON.parse(init.body).action === "departments" ? Promise.resolve(s.departments()) : s.fetch(url, init)));
  vi.spyOn(console, "error").mockImplementation(() => {});
  s.roles = ["hub_admin"];
  s.people = [tess];
  for (const k of Object.keys(saved)) delete saved[k];
  s.rpc.mockReset().mockImplementation(async (fn: string) =>
    saved[fn] ?? (fn === "hub_my_roles" ? { data: s.roles, error: null } : fn === "hub_brain_people" ? { data: s.people, error: null } : { data: true, error: null }));
});

describe("role gate, when the page is bypassed", () => {
  it.each([[[]], [["meeting_stc_dm"]], [["salon_viewer"]], [["ai_training_editor"]], [null]])("%j: nothing is read, created or revoked", async (roles) => {
    s.roles = roles;
    expect(await createBrainLinkAction("u1", access("staff", "stc"))).toMatchObject({ ok: false });
    expect(await revokeBrainLinkAction("k1")).toMatchObject({ ok: false });
    expect(await setBrainCompanyAction("u1", "stc")).toMatchObject({ ok: false });
    expect(await updateBrainLinkPermissionsAction("k1", access("staff", "stc"))).toMatchObject({ ok: false });
    expect(await setBuiltInConfidentialAction("env_demo", true)).toMatchObject({ ok: false });
    expect(calls("hub_brain_company_set")).toHaveLength(0);
    expect(s.fetch).not.toHaveBeenCalled();
    expect(calls("hub_brain_people")).toHaveLength(0);
  });
});

describe("create", () => {
  it("fills in the request from the database, stores only the key id, and returns the link once", async () => {
    s.roles = ["meeting_leadership"];
    s.fetch.mockResolvedValue(brain({ key: { id: 7, key_value: "personal/secret" } }));
    const res = await createBrainLinkAction("u1", access("manager", "stc", { hub: true, departments: ["Leadership", "SOPs"] }));
    expect(res).toEqual({ ok: true, keyId: "7", url: "https://brain.test/mcp/personal%2Fsecret", access: access("manager", "stc", { hub: true, departments: ["Leadership", "SOPs"] }) });
    expect(s.fetch.mock.calls[0][0]).toBe("https://brain.test/api/admin");
    expect(s.fetch.mock.calls[0][1]).toMatchObject({ method: "POST", redirect: "error" });
    expect(sent()).toEqual([{ key: SECRET, action: "create", name: "Tess M", role: "manager", opsBrand: "stc", readDepartments: ["Leadership", "SOPs", "Notes: Tess M"], writeDepartments: ["SOPs", "Notes: Tess M"], stores: [], hubAccess: true, hubMemberName: "Tess Manager", confidential: false }]);
    expect(calls("hub_brain_link_add")).toEqual([["hub_brain_link_add", { p_user: "u1", p_name: "Tess M", p_key_id: "7" }]]);
    expect(JSON.stringify(s.rpc.mock.calls)).not.toContain("secret");
    expect(JSON.stringify(res)).not.toContain(SECRET);
  });
  it("refuses a bad role or brand, an unknown person and a disabled one", async () => {
    expect(await createBrainLinkAction("u1", access("owner" as never, "stc"))).toMatchObject({ ok: false });
    expect(await createBrainLinkAction("u1", access("staff", null))).toMatchObject({ ok: false });
    expect(await createBrainLinkAction("nobody", access("staff", "stc"))).toMatchObject({ ok: false });
    s.people = [{ ...tess, disabled: true }];
    expect(await createBrainLinkAction("u1", access("staff", "stc"))).toMatchObject({ ok: false });
    expect(s.fetch).not.toHaveBeenCalled();
  });
  it("cancels the new key when the Hub cannot record it", async () => {
    saved.hub_brain_link_add = { data: null, error: { code: "23505" } };
    s.fetch.mockResolvedValueOnce(brain({ key: { id: "k9", key_value: "p" } })).mockResolvedValueOnce(brain({}));
    expect(await createBrainLinkAction("u1", access("staff", "stc"))).toMatchObject({ ok: false });
    expect(sent()[1]).toEqual({ key: SECRET, action: "revoke", id: "k9" });
  });
  it("cancels a key that came back without its secret, and logs field names only", async () => {
    s.fetch.mockResolvedValueOnce(brain({ key: { id: "k9", surprise: "hidden-value" } })).mockResolvedValueOnce(brain({}));
    expect(await createBrainLinkAction("u1", access("staff", "stc"))).toMatchObject({ ok: false });
    expect(sent()[1]).toMatchObject({ action: "revoke", id: "k9" });
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("surprise");
    expect(logged).not.toContain("hidden-value");
  });
  it("keeps one active link per person, unless the old one was revoked in the brain", async () => {
    s.people = [{ ...tess, link: { key_id: "k1", status: "active", created_at: "" } }];
    s.fetch.mockResolvedValueOnce(brain({ keys: [{ id: "k1", name: "Tess M" }] }));
    expect(await createBrainLinkAction("u1", access("staff", "stc"))).toMatchObject({ ok: false });
    s.fetch.mockResolvedValueOnce(brain({ keys: [{ id: "k1", name: "Tess M", revoked_at: "2026-12-30" }] })).mockResolvedValueOnce(brain({ key: { id: "k2", key_value: "p" } }));
    expect(await createBrainLinkAction("u1", access("staff", "stc"))).toMatchObject({ ok: true, keyId: "k2" });
    expect(calls("hub_brain_link_revoked")).toEqual([["hub_brain_link_revoked", { p_key_id: "k1" }]]);
  });
  it("says so when the brain refuses the Hub's key, is down, or is not set up, without repeating its answer", async () => {
    s.fetch.mockResolvedValueOnce(brain({ error: `bad key ${SECRET}` }, 401)).mockRejectedValueOnce(new Error("down"));
    for (let i = 0; i < 2; i++) {
      const res = await createBrainLinkAction("u1", access("staff", "stc"));
      expect(res.ok).toBe(false);
      expect(JSON.stringify(res)).not.toContain(SECRET);
    }
    vi.stubEnv("BRAIN_URL", "http://brain.test");
    expect(await createBrainLinkAction("u1", access("staff", "stc"))).toMatchObject({ ok: false });
    expect(s.fetch).toHaveBeenCalledTimes(2);
  });
});

describe("revoke", () => {
  it("revokes in the brain, then records it; only links the Hub made", async () => {
    s.people = [{ ...tess, disabled: true, link: { key_id: "k1", status: "active", created_at: "" } }];
    expect(await revokeBrainLinkAction("someone-elses")).toMatchObject({ ok: false });
    expect(s.fetch).not.toHaveBeenCalled();
    s.fetch.mockResolvedValue(brain({ ok: true }));
    expect(await revokeBrainLinkAction("k1")).toEqual({ ok: true });
    expect(sent()).toEqual([{ key: SECRET, action: "revoke", id: "k1" }]);
    expect(calls("hub_brain_link_revoked")).toHaveLength(1);
  });
  it("leaves the Hub's record alone when the brain fails", async () => {
    s.people = [{ ...tess, link: { key_id: "k1", status: "active", created_at: "" } }];
    s.fetch.mockResolvedValue(brain({}, 500));
    expect(await revokeBrainLinkAction("k1")).toMatchObject({ ok: false });
    expect(calls("hub_brain_link_revoked")).toHaveLength(0);
  });
});

describe("company", () => {
  it("is saved for the person; anything but the three choices is refused", async () => {
    expect(await setBrainCompanyAction("u1", "both")).toEqual({ ok: true });
    expect(await setBrainCompanyAction("u1", "crunch" as never)).toMatchObject({ ok: false });
    expect(calls("hub_brain_company_set")).toEqual([["hub_brain_company_set", { p_user: "u1", p_company: "both" }]]);
    saved.hub_brain_company_set = { data: null, error: { code: "42501" } };
    expect(await setBrainCompanyAction("u1", "stc")).toMatchObject({ ok: false });
  });
  it("both: refused for Staff, sent without a brand otherwise, and kept for the table", async () => {
    expect(await createBrainLinkAction("u1", access("staff", "both"))).toMatchObject({ ok: false });
    expect(s.fetch).not.toHaveBeenCalled();
    s.fetch.mockResolvedValue(brain({ key: { id: "k1", key_value: "p" } }));
    expect(await createBrainLinkAction("u1", access("manager", "both"))).toMatchObject({ ok: true });
    expect(sent()[0]).not.toHaveProperty("opsBrand");
    expect(calls("hub_brain_company_set")).toEqual([["hub_brain_company_set", { p_user: "u1", p_company: "both" }]]);
  });
});

it("someone new from Woven, without a Hub account: linked by their Woven id, with no L10 access", async () => {
  s.people = [{ user_id: null, woven_id: "w1", name: "Nia New", roles: [], rooms: [], app_role: "salon_director", company: "stc", disabled: false, link: null }];
  s.fetch.mockResolvedValue(brain({ key: { id: "k1", key_value: "p", stores: ["66"] } }));
  expect(await createBrainLinkAction("w1", access("manager", "bcs", { stores: ["66"] }))).toMatchObject({ ok: true });
  expect(sent()[0]).toMatchObject({ name: "Nia New", role: "manager", opsBrand: "bcs", hubAccess: false, hubMemberName: "" });
  expect(calls("hub_brain_link_add_woven")).toEqual([["hub_brain_link_add_woven", { p_woven_id: "w1", p_name: "Nia New", p_key_id: "k1" }]]);
  expect(calls("hub_brain_link_add")).toHaveLength(0);
  expect(calls("hub_brain_company_set")).toHaveLength(0);
});

describe("the access is what was chosen", () => {
  it("a key that allows more, or without the confidential setting, is cancelled", async () => {
    const key = { id: "k1", key_value: "p", role: "manager", brands: ["stc"], read_departments: ["SOPs", "Notes: Tess M"], write_departments: ["SOPs", "Notes: Tess M"], hub_access: false };
    s.fetch.mockImplementation(async (_, init) => brain(JSON.parse(init.body).action === "create" ? { key } : { revoked: true }));
    expect(await createBrainLinkAction("u1", access("manager", "stc"))).toMatchObject({ ok: true, access: access("manager", "stc") });
    key.read_departments = ["SOPs", "Leadership"];
    expect(await createBrainLinkAction("u1", access("manager", "stc"))).toMatchObject({ ok: false });
    Object.assign(key, { role: "leadership", read_departments: ["SOPs"] });
    expect(await createBrainLinkAction("u1", access("leadership", "both", { confidential: true }))).toMatchObject({ ok: false });
    expect(sent().filter((b) => b.action === "revoke")).toHaveLength(2);
  });
  it("nothing is created while the brain cannot say which departments it has, or for one it has not", async () => {
    expect(await createBrainLinkAction("u1", access("manager", "stc", { departments: ["Secret"] }))).toMatchObject({ ok: false });
    s.departments = () => brain({ error: "Unknown action." }, 400);
    expect(await createBrainLinkAction("u1", access("manager", "stc"))).toMatchObject({ ok: false });
    expect(s.fetch).not.toHaveBeenCalled();
  });
});

describe("edit access", () => {
  const key = { id: "k1", name: "Tess M", key_value: "hidden", role: "manager", brands: ["stc"], read_departments: ["Ops-Sun-Tan-City", "Notes: Tess M"], hub_access: false, confidential: false };
  beforeEach(() => { s.people = [{ ...tess, link: { key_id: "k1", status: "active", created_at: "" } }]; });
  it("sends only what changed, and answers with what the link now allows, never the key", async () => {
    let now: object = key;
    s.fetch.mockImplementation(async (_, init) => {
      if (JSON.parse(init.body).action === "update") now = { ...key, read_departments: ["SOPs"], write_departments: ["SOPs"], hub_access: true };
      return brain({ keys: [now] });
    });
    const wanted = access("manager", "stc", { hub: true });
    const res = await updateBrainLinkPermissionsAction("k1", wanted);
    expect(res).toEqual({ ok: true, access: wanted });
    expect(sent().find((b) => b.action === "update")).toEqual({ key: SECRET, action: "update", id: "k1", opsBrand: "stc", readDepartments: ["SOPs", "Notes: Tess M"], writeDepartments: ["SOPs", "Notes: Tess M"], hubAccess: true, hubMemberName: "Tess Manager" });
  });
  it("says so when the brain did not apply it, and leaves other people's keys alone", async () => {
    s.fetch.mockImplementation(async () => brain({ keys: [key, { ...key, id: "other" }] }));
    expect(await updateBrainLinkPermissionsAction("k1", access("staff", "stc"))).toMatchObject({ ok: false });
    s.fetch.mockClear();
    expect(await updateBrainLinkPermissionsAction("other", access("staff", "stc"))).toMatchObject({ ok: false });
    expect(sent().some((b) => b.action === "update")).toBe(false);
  });
});

it("a new access level always takes its departments and brand along, or the brain would reset them", async () => {
  s.people = [{ ...tess, link: { key_id: "k1", status: "active", created_at: "" } }];
  const key = { id: "k1", name: "Tess M", role: "leadership", brands: ["stc"], read_departments: ["SOPs"], hub_access: true, confidential: false };
  s.fetch.mockImplementation(async () => brain({ keys: [key] }));
  await updateBrainLinkPermissionsAction("k1", access("manager", "stc", { hub: true }));
  expect(sent().find((b) => b.action === "update")).toEqual({ key: SECRET, action: "update", id: "k1", role: "manager", opsBrand: "stc", readDepartments: ["SOPs", "Notes: Tess M"], writeDepartments: ["SOPs", "Notes: Tess M"] });
});

it("reads the brain's departments, and refuses an answer that does not say which are private", async () => {
  s.departments = () => brain({ departments: ["Leadership", "Curt"], sharedDepartments: ["Leadership"], privateDepartments: ["Curt"], personalFolderPattern: "Notes: <name>", roomDepartment: { hr: "People-HR" }, roomLabels: { hr: "JBA HR L10" } });
  expect(await getBrainDepartments()).toEqual({ ok: true, departments: ["Leadership", "Curt"], private: ["Curt"], rooms: { hr: "People-HR" } });
  s.departments = () => brain({ departments: ["Leadership", "Curt"], roomDepartment: {} });
  expect(await getBrainDepartments()).toMatchObject({ ok: false });
});

it("built-in keys: only the confidential flag, and only on a built-in key", async () => {
  const demo = { id: "env_demo", name: "Demo", managed: "env", role: "demo", confidential: false };
  s.fetch.mockImplementation(async (_, init) => brain(JSON.parse(init.body).action === "update" ? { key: { ...demo, confidential: true } } : { keys: [demo, { id: "k1", name: "Tess M", managed: "stored" }] }));
  expect(await setBuiltInConfidentialAction("k1", true)).toMatchObject({ ok: false });
  expect(await setBuiltInConfidentialAction("env_demo", true)).toEqual({ ok: true });
  expect(sent().filter((b) => b.action === "update")).toEqual([{ key: SECRET, action: "update", id: "env_demo", confidential: true }]);
});

it("one brand to both: sends the departments the brain reads the brands from, and never leaves a link without a brand", async () => {
  s.people = [{ ...tess, link: { key_id: "k1", status: "active", created_at: "" } }];
  const ops = ["Ops-Sun-Tan-City", "Ops-Buff-City-Soap"];
  s.departments = () => brain({ departments: [...ops, "SOPs"], privateDepartments: [], roomDepartment: {} });
  const key = { id: "k1", name: "Tess M", role: "manager", brands: ["stc"], read_departments: ops, write_departments: [] as string[], hub_access: false, confidential: false };
  let now = key;
  s.fetch.mockImplementation(async (_, init) => {
    if (JSON.parse(init.body).action === "update") now = { ...key, brands: ["stc", "bcs"], write_departments: ops };
    return brain({ keys: [now] });
  });
  const both = { ...access("manager", "both"), departments: ops };
  expect(await updateBrainLinkPermissionsAction("k1", { ...both, departments: ["SOPs"] })).toMatchObject({ ok: false, message: expect.stringContaining("both Ops departments") });
  expect(sent().some((b) => b.action === "update")).toBe(false);
  expect(await updateBrainLinkPermissionsAction("k1", both)).toEqual({ ok: true, access: both });
  const own = "Notes: Tess M";
  expect(sent().find((b) => b.action === "update")).toEqual({ key: SECRET, action: "update", id: "k1", readDepartments: [...ops, own], writeDepartments: [...ops, own] });
});

describe("stores", () => {
  const sd = { user_id: "u2", name: "Sam Director", roles: [], rooms: [], app_role: "salon_director", company: "stc", disabled: false, link: null as unknown };
  const created = (stores?: string[]) => brain({ key: { id: "k1", key_value: "p", stores } });
  beforeEach(() => { s.people = [sd]; });
  it("picking a store sends its code; a store leader without one, another brand's, or an unknown one is refused", async () => {
    for (const stores of [[], ["66"], ["Kearney"]]) expect(await createBrainLinkAction("u2", access("staff", "stc", { stores }))).toMatchObject({ ok: false });
    expect(s.fetch).not.toHaveBeenCalled();
    s.fetch.mockResolvedValue(created(["0309"]));
    expect(await createBrainLinkAction("u2", access("staff", "stc", { stores: ["0309"] }))).toMatchObject({ ok: true });
    expect(sent()[0]).toMatchObject({ action: "create", stores: ["0309"] });
  });
  it("a brain that leaves the stores off: the link, which would show every store, is cancelled", async () => {
    s.fetch.mockResolvedValueOnce(created()).mockResolvedValueOnce(brain({ revoked: true }));
    expect(await createBrainLinkAction("u2", access("staff", "stc", { stores: ["0309"] }))).toMatchObject({ ok: false });
    expect(sent()[1]).toMatchObject({ action: "revoke", id: "k1" });
  });
  it.each([["district_manager", "manager"], ["district_manager", "leadership"]] as const)("a %s with %s access is sent []; stores are refused", async (app_role, role) => {
    s.people = [{ ...sd, app_role }];
    expect(await createBrainLinkAction("u2", access(role, "stc", { stores: ["0309"] }))).toMatchObject({ ok: false });
    s.fetch.mockResolvedValue(created([]));
    expect(await createBrainLinkAction("u2", access(role, "stc"))).toMatchObject({ ok: true });
    expect(sent()[0].stores).toEqual([]);
  });
  it("editing sends only the stores when only they changed", async () => {
    s.people = [{ ...sd, link: { key_id: "k1", status: "active", created_at: "" } }];
    const key = { id: "k1", name: "Sam Director", role: "staff", brands: ["stc"], read_departments: ["SOPs"], write_departments: [], stores: [] as string[], hub_access: false, confidential: false };
    s.fetch.mockImplementation(async (_, init) => {
      const a = JSON.parse(init.body);
      if (a.action === "update") key.stores = a.stores;
      return brain({ keys: [key] });
    });
    expect(await updateBrainLinkPermissionsAction("k1", access("staff", "stc", { stores: ["0309"] }))).toMatchObject({ ok: true });
    expect(sent().find((b) => b.action === "update")).toEqual({ key: SECRET, action: "update", id: "k1", stores: ["0309"] });
  });
});

it("another leader's private folder is refused", async () => {
  s.departments = () => brain({ ...catalog, departments: [...catalog.departments, "Curt"], privateDepartments: ["Curt"] });
  expect(await createBrainLinkAction("u1", access("manager", "stc", { departments: ["SOPs", "Curt"] }))).toMatchObject({ ok: false });
  expect(s.fetch).not.toHaveBeenCalled();
});

it.each([
  ["adding notes was not turned on", "manager", { write_departments: [] }],
  ["reading was not turned off", "leadership", { read_departments: ["SOPs", "Leadership"] }],
] as const)("an edit is not reported as saved when %s", async (_, role, kept) => {
  s.people = [{ ...tess, link: { key_id: "k1", status: "active", created_at: "" } }];
  const key = { id: "k1", name: "Tess M", role, brands: ["stc"], read_departments: ["SOPs"], write_departments: ["SOPs"], stores: [], hub_access: role === "leadership", confidential: false, ...kept };
  s.fetch.mockImplementation(async () => brain({ keys: [key] }));
  expect(await updateBrainLinkPermissionsAction("k1", access(role, "stc", { hub: role === "leadership" }))).toMatchObject({ ok: false, message: expect.stringContaining("did not apply") });
});
