import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ roles: [] as unknown, name: "Marissa Lempka", fetch: vi.fn(), answers: {} as Record<string, unknown> }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/salon/supabase.server", () => ({
  supabaseConfig: () => ({ url: "x", key: "k" }),
  createRequestClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "me", user_metadata: { full_name: "Pretend Name" } } } }) },
    rpc: async (fn: string) => ({ data: fn === "hub_my_roles" ? s.roles : [{ user_id: "me", name: s.name }], error: null }),
  }),
}));
import { approveAction, autoApproveAction, editAction, loadApprovalsAction, skipAction, undoAction } from "./actions";
import { GET } from "./count/route";

const sent = () => s.fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
const writes = () => sent().filter((b) => !["pending", "history"].includes(b.action));

beforeEach(() => {
  vi.stubEnv("SALON_DATA_SOURCE", "supabase");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://x.supabase.co");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY", "k");
  vi.stubEnv("BRAIN_URL", "https://brain.test");
  vi.stubEnv("BRAIN_LEADERSHIP_KEY", "LEADKEY");
  vi.spyOn(console, "error").mockImplementation(() => {});
  s.roles = ["hub_admin"];
  s.name = "Marissa Lempka";
  s.answers = { pending: { count: 1, departments: [{ department: "SOPs", auto_approve: false, notes: [{ id: "a", kind: "note", title: "T", text: "old" }], skills: [] }] }, history: { history: [{ id: "act_1", action: "approve" }] }, undo: { ok: true, undone: { id: "act_1" } } };
  vi.stubGlobal("fetch", s.fetch.mockReset().mockImplementation(async (_url: string, init: { body: string }) => new Response(JSON.stringify(s.answers[JSON.parse(init.body).action] ?? { ok: true }))));
});

describe("who may decide, when the page is bypassed", () => {
  const all = () => Promise.all([loadApprovalsAction(), approveAction("a"), skipAction("a", ""), editAction("a", "old", "new"), undoAction("act_1"), autoApproveAction("SOPs", true)]);
  it.each([[["meeting_stc_dm"], "Curt Bowen"], [["salon_viewer"], "X"], [[], "X"], [["meeting_leadership"], "Curt Bowen"]])("%j named %s: nothing reaches the brain", async (roles, name) => {
    s.roles = roles;
    s.name = name;
    expect((await all()).every((r) => !r.ok)).toBe(true);
    expect((await GET()).status).toBe(404);
    expect(s.fetch).not.toHaveBeenCalled();
  });
  it.each([[["hub_admin"], "Any Admin"], [["hub_admin", "meeting_leadership"], "Curt Bowen"]])("%j named %s may", async (roles, name) => {
    s.roles = roles;
    s.name = name;
    expect(await approveAction("a")).toMatchObject({ ok: true });
    expect(sent()).toEqual([{ key: "LEADKEY", action: "approve", id: "a", actor: name }]);
  });
});

it("sends each decision under the name in the database, not the one the account gives itself", async () => {
  await skipAction("a", " dup ");
  await skipAction("a", "");
  await editAction("a", "old", "new text");
  await undoAction("act_1");
  await autoApproveAction("SOPs", true);
  const by = { key: "LEADKEY", actor: "Marissa Lempka" };
  expect(writes()).toEqual([
    { ...by, action: "skip", id: "a", reason: "dup" },
    { ...by, action: "skip", id: "a" },
    { ...by, action: "edit", id: "a", text: "new text" },
    { ...by, action: "undo" },
    { ...by, action: "set_auto_approve", department: "SOPs", on: true },
  ]);
});

it("does not overwrite a newer edit, or edit something already decided", async () => {
  expect(await editAction("a", "older", "mine")).toMatchObject({ ok: false });
  expect(await editAction("gone", "old", "mine")).toMatchObject({ ok: false });
  expect(await editAction("a", "old", "  ")).toMatchObject({ ok: false });
  expect(writes()).toEqual([]);
});

it("does not undo a different action than the one shown, and says so if another slipped in", async () => {
  expect(await undoAction("act_0")).toMatchObject({ ok: false });
  expect(writes()).toEqual([]);
  s.answers.undo = { ok: true, undone: { id: "act_2" } };
  expect(await undoAction("act_1")).toMatchObject({ ok: false, message: expect.stringContaining("different action") });
});

it("the count comes from the brain, and is unknown rather than 0 when the brain cannot say", async () => {
  const res = await GET();
  expect(await res.json()).toEqual({ count: 1 });
  expect(res.headers.get("cache-control")).toBe("no-store");
  s.answers.pending = { surprise: [] };
  expect(await (await GET()).json()).toEqual({ count: null });
});

it("says plainly when the brain has no approvals yet; a missing history does not hide the list", async () => {
  s.fetch.mockResolvedValue(new Response(JSON.stringify({ error: "Unknown action." }), { status: 400 }));
  expect(await approveAction("a")).toMatchObject({ ok: false, message: expect.stringContaining("needs updating") });
  s.fetch.mockImplementation(async (_u: string, init: { body: string }) => JSON.parse(init.body).action === "pending" ? new Response(JSON.stringify(s.answers.pending)) : new Response("{}", { status: 500 }));
  expect(await loadApprovalsAction()).toMatchObject({ ok: true, history: [], historyError: expect.any(String) });
});

it("passes on why the brain said no, without its ids or any key", async () => {
  s.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Suggestion sug_9 is already skipped." }), { status: 409 }));
  expect(await approveAction("a")).toEqual({ ok: false, message: "Company Brain: Suggestion is already skipped." });
  s.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ error: "bad LEADKEY" }), { status: 400 }));
  expect(JSON.stringify(await approveAction("a"))).not.toContain("LEADKEY");
});
