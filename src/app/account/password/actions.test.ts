import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = {
  getUser: vi.fn(),
  signInWithPassword: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
};
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: vi.fn() }) }));
vi.mock("@/lib/meetings/data.server", () => ({ fixtureMode: () => false }));
vi.mock("@/lib/salon/supabase.server", () => ({
  supabaseConfig: () => ({ url: "http://x", key: "k" }),
  createRequestClient: async () => ({ auth }),
}));

import { changePassword } from "./actions";

const form = (current: string, next: string, confirm = next) => {
  const f = new FormData();
  f.set("current", current);
  f.set("next", next);
  f.set("confirm", confirm);
  return f;
};
const GOOD = "a brand new passphrase";
let n = 0;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.SALON_DATA_SOURCE = "supabase";
  process.env.LEADERSHIP_HUB_SUPABASE_URL = "http://x";
  process.env.LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY = "k";
  // A different person each test, so the attempt limiter starts clean.
  auth.getUser.mockResolvedValue({ data: { user: { id: `user-${++n}`, email: "pat@example.com" } } });
  auth.signInWithPassword.mockResolvedValue({ error: null });
  auth.updateUser.mockResolvedValue({ error: null });
  auth.signOut.mockResolvedValue({ error: null });
});

describe("changePassword", () => {
  it("checks the current password, sets the new one, remembers it was changed, and signs out the other sessions", async () => {
    const r = await changePassword({}, form("old temporary pw", GOOD));
    expect(r).toEqual({ done: true });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "pat@example.com", password: "old temporary pw" });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: GOOD, data: { password_changed_at: expect.any(String) } });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(auth.signInWithPassword.mock.invocationCallOrder[0]).toBeLessThan(auth.updateUser.mock.invocationCallOrder[0]);
  });
  it("refuses a short, mismatched, unchanged or missing password before touching Supabase", async () => {
    for (const f of [form("old temporary pw", "short"), form("old temporary pw", GOOD, "different"), form(GOOD, GOOD), form("", GOOD)]) {
      expect((await changePassword({}, f)).error).toBeTruthy();
    }
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });
  it("does not change anything when the current password is wrong, with a plain message that never echoes a password", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });
    const r = await changePassword({}, form("wrong guess", GOOD));
    expect(r).toEqual({ error: "Your current password was not correct." });
    expect(JSON.stringify(r)).not.toContain(GOOD);
    expect(JSON.stringify(r)).not.toContain("wrong guess");
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("locks that person out after five wrong current passwords, even for the right one", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { message: "bad" } });
    for (let i = 0; i < 5; i++) await changePassword({}, form("wrong guess", GOOD));
    auth.signInWithPassword.mockResolvedValue({ error: null });
    auth.signInWithPassword.mockClear();
    const r = await changePassword({}, form("right one", GOOD));
    expect(r.error).toMatch(/Too many tries/);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it("gives a generic message when Supabase refuses the new password (and says nothing about why)", async () => {
    auth.updateUser.mockResolvedValue({ error: { message: "Password is known to be weak and easy to guess" } });
    const r = await changePassword({}, form("old temporary pw", GOOD));
    expect(r.error).toMatch(/could not be changed/);
    expect(r.error).not.toMatch(/weak/);
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("still reports success if ending the other sessions fails (the password did change)", async () => {
    auth.signOut.mockResolvedValue({ error: { message: "nope" } });
    expect(await changePassword({}, form("old temporary pw", GOOD))).toEqual({ done: true });
  });
  it("asks a signed-out person to sign in", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null } });
    expect((await changePassword({}, form("old temporary pw", GOOD))).error).toMatch(/sign in again/);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it("does nothing when sign-in is not configured", async () => {
    delete process.env.SALON_DATA_SOURCE;
    expect((await changePassword({}, form("old temporary pw", GOOD))).error).toMatch(/not configured/);
    expect(auth.getUser).not.toHaveBeenCalled();
  });
});
