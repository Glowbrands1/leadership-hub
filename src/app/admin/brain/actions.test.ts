import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ roles: [] as unknown, people: [] as unknown[], rpc: vi.fn(), fetch: vi.fn() }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/salon/supabase.server", () => ({ supabaseConfig: () => ({ url: "x", key: "k" }), createRequestClient: async () => ({ rpc: s.rpc }) }));
import { createBrainLinkAction, revokeBrainLinkAction, setBrainCompanyAction } from "./actions";

const SECRET = "leadership-key-value";
const tess = { user_id: "u1", name: "Tess M", roles: ["meeting_stc_dm"], rooms: [{ key: "stc-dm", name: "STC DM L10", member: "Tess Manager" }], disabled: false, link: null as unknown };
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
  vi.stubGlobal("fetch", s.fetch.mockReset());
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
    expect(await createBrainLinkAction("u1", "staff", "stc")).toMatchObject({ ok: false });
    expect(await revokeBrainLinkAction("k1")).toMatchObject({ ok: false });
    expect(await setBrainCompanyAction("u1", "stc")).toMatchObject({ ok: false });
    expect(calls("hub_brain_company_set")).toHaveLength(0);
    expect(s.fetch).not.toHaveBeenCalled();
    expect(calls("hub_brain_people")).toHaveLength(0);
  });
});

describe("create", () => {
  it("fills in the request from the database, stores only the key id, and returns the link once", async () => {
    s.roles = ["meeting_leadership"];
    s.fetch.mockResolvedValue(brain({ key: { id: 7, key_value: "personal/secret" } }));
    const res = await createBrainLinkAction("u1", "manager", "stc");
    expect(res).toEqual({ ok: true, keyId: "7", url: "https://brain.test/mcp/personal%2Fsecret" });
    expect(s.fetch.mock.calls[0][0]).toBe("https://brain.test/api/admin");
    expect(s.fetch.mock.calls[0][1]).toMatchObject({ method: "POST", redirect: "error" });
    expect(sent()).toEqual([{ key: SECRET, action: "create", name: "Tess M", role: "manager", opsBrand: "stc", hubAccess: true, hubMemberName: "Tess Manager" }]);
    expect(calls("hub_brain_link_add")).toEqual([["hub_brain_link_add", { p_user: "u1", p_name: "Tess M", p_key_id: "7" }]]);
    expect(JSON.stringify(s.rpc.mock.calls)).not.toContain("secret");
    expect(JSON.stringify(res)).not.toContain(SECRET);
  });
  it("refuses a bad role or brand, an unknown person and a disabled one", async () => {
    expect(await createBrainLinkAction("u1", "owner" as never, "stc")).toMatchObject({ ok: false });
    expect(await createBrainLinkAction("u1", "staff", "" as never)).toMatchObject({ ok: false });
    expect(await createBrainLinkAction("nobody", "staff", "stc")).toMatchObject({ ok: false });
    s.people = [{ ...tess, disabled: true }];
    expect(await createBrainLinkAction("u1", "staff", "stc")).toMatchObject({ ok: false });
    expect(s.fetch).not.toHaveBeenCalled();
  });
  it("cancels the new key when the Hub cannot record it", async () => {
    saved.hub_brain_link_add = { data: null, error: { code: "23505" } };
    s.fetch.mockResolvedValueOnce(brain({ key: { id: "k9", key_value: "p" } })).mockResolvedValueOnce(brain({}));
    expect(await createBrainLinkAction("u1", "staff", "stc")).toMatchObject({ ok: false });
    expect(sent()[1]).toEqual({ key: SECRET, action: "revoke", id: "k9" });
  });
  it("cancels a key that came back without its secret, and logs field names only", async () => {
    s.fetch.mockResolvedValueOnce(brain({ key: { id: "k9", surprise: "hidden-value" } })).mockResolvedValueOnce(brain({}));
    expect(await createBrainLinkAction("u1", "staff", "stc")).toMatchObject({ ok: false });
    expect(sent()[1]).toMatchObject({ action: "revoke", id: "k9" });
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("surprise");
    expect(logged).not.toContain("hidden-value");
  });
  it("keeps one active link per person, unless the old one was revoked in the brain", async () => {
    s.people = [{ ...tess, link: { key_id: "k1", status: "active", created_at: "" } }];
    s.fetch.mockResolvedValueOnce(brain({ keys: [{ id: "k1", name: "Tess M" }] }));
    expect(await createBrainLinkAction("u1", "staff", "stc")).toMatchObject({ ok: false });
    s.fetch.mockResolvedValueOnce(brain({ keys: [{ id: "k1", name: "Tess M", revoked_at: "2026-12-30" }] })).mockResolvedValueOnce(brain({ key: { id: "k2", key_value: "p" } }));
    expect(await createBrainLinkAction("u1", "staff", "stc")).toMatchObject({ ok: true, keyId: "k2" });
    expect(calls("hub_brain_link_revoked")).toEqual([["hub_brain_link_revoked", { p_key_id: "k1" }]]);
  });
  it("says so when the brain refuses the Hub's key, is down, or is not set up, without repeating its answer", async () => {
    s.fetch.mockResolvedValueOnce(brain({ error: `bad key ${SECRET}` }, 401)).mockRejectedValueOnce(new Error("down"));
    for (let i = 0; i < 2; i++) {
      const res = await createBrainLinkAction("u1", "staff", "stc");
      expect(res.ok).toBe(false);
      expect(JSON.stringify(res)).not.toContain(SECRET);
    }
    vi.stubEnv("BRAIN_URL", "http://brain.test");
    expect(await createBrainLinkAction("u1", "staff", "stc")).toMatchObject({ ok: false });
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
    expect(await createBrainLinkAction("u1", "staff", "both")).toMatchObject({ ok: false });
    expect(s.fetch).not.toHaveBeenCalled();
    s.fetch.mockResolvedValue(brain({ key: { id: "k1", key_value: "p" } }));
    expect(await createBrainLinkAction("u1", "manager", "both")).toMatchObject({ ok: true });
    expect(sent()[0]).not.toHaveProperty("opsBrand");
    expect(calls("hub_brain_company_set")).toEqual([["hub_brain_company_set", { p_user: "u1", p_company: "both" }]]);
  });
});
