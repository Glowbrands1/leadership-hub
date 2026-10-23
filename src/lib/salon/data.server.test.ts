import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeFixture } from "./test-fixture";

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [] }) }));

const { loadEncrypted, loadFromDatabase, loadSalonDataset } = await import("./data.server");
const { encryptDataset } = await import("./dataset-crypto");

function client(user: unknown, result: { data: unknown; error: { code?: string } | null }) {
  const rpc = vi.fn(async () => result);
  return { auth: { getUser: async () => ({ data: { user } }) }, rpc };
}

describe("loadFromDatabase", () => {
  it("asks for sign-in and never queries the data without a session", async () => {
    const c = client(null, { data: makeFixture(), error: null });
    expect(await loadFromDatabase(c)).toEqual({ status: "signin" });
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("reports no access when the database refuses the person (no salon_viewer role)", async () => {
    expect(await loadFromDatabase(client({ id: "u1" }, { data: null, error: { code: "42501" } }))).toEqual({ status: "forbidden" });
  });

  it("returns the dataset for a viewer, as the database sent it", async () => {
    const data = makeFixture();
    const c = client({ id: "u1" }, { data, error: null });
    expect(await loadFromDatabase(c)).toEqual({ status: "ok", data });
    expect(c.rpc).toHaveBeenCalledWith("salon_dataset");
  });

  it("treats other errors and incomplete data as unreadable, without showing partial data", async () => {
    expect((await loadFromDatabase(client({ id: "u1" }, { data: null, error: { code: "PGRST202" } }))).status).toBe("invalid");
    expect((await loadFromDatabase(client({ id: "u1" }, { data: { SALONS: {} }, error: null }))).status).toBe("invalid");
  });
});

describe("loadSalonDataset", () => {
  let dir: string;
  let file: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "salon-"));
    file = path.join(dir, "data.json");
    await writeFile(file, JSON.stringify(makeFixture()));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("reports the database source as unavailable until it is configured", async () => {
    expect(await loadSalonDataset({ SALON_DATA_SOURCE: "supabase" })).toEqual({ status: "missing" });
    // Another app's generic settings are never used.
    const generic = { NEXT_PUBLIC_SUPABASE_URL: "https://other-app.supabase.co", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_other" };
    expect(await loadSalonDataset({ SALON_DATA_SOURCE: "supabase", ...generic })).toEqual({ status: "missing" });
    expect(await loadSalonDataset({ SALON_DATA_SOURCE: "supabase", LEADERSHIP_HUB_SUPABASE_URL: "https://x.supabase.co" })).toEqual({ status: "missing" });
  });

  it("asks a signed-out visitor to sign in when the database source is configured", async () => {
    const env = { SALON_DATA_SOURCE: "supabase", LEADERSHIP_HUB_SUPABASE_URL: "https://example.supabase.co", LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" };
    expect(await loadSalonDataset(env)).toEqual({ status: "signin" });
  });

  it("serves the fictional sample set anywhere, marked as sample", async () => {
    const result = await loadSalonDataset({ SALON_DATA_SOURCE: "sample", VERCEL_ENV: "production" });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.sample).toBe(true);
    expect(Object.values(result.data.SALONS).every((s) => s.name.startsWith("Sample "))).toBe(true);
  });

  it("opens the encrypted copy only with the right key, without exposing partial data", () => {
    const key = Buffer.alloc(32, 7).toString("base64");
    const file = encryptDataset(JSON.stringify(makeFixture()), key);
    expect(file.ciphertext).not.toContain("Testville");
    expect(loadEncrypted(key, file)).toEqual({ status: "ok", data: makeFixture() });
    expect(loadEncrypted(Buffer.alloc(32, 8).toString("base64"), file).status).toBe("invalid");
    expect(loadEncrypted(undefined, file)).toEqual({ status: "missing" });
    expect(loadEncrypted(key, { ...file, ciphertext: file.ciphertext.slice(4) }).status).toBe("invalid");
  });

  it("reads the private file locally but never on Production", async () => {
    expect((await loadSalonDataset({ SALON_DATA_FILE: file })).status).toBe("ok");
    expect((await loadSalonDataset({ SALON_DATA_FILE: file, VERCEL_ENV: "production" })).status).toBe("blocked");
    expect(await loadSalonDataset({ SALON_DATA_FILE: path.join(dir, "absent.json") })).toEqual({ status: "missing" });
  });
});
