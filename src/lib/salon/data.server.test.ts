import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeFixture } from "./test-fixture";

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [] }) }));

const { contentChecksum, editContextFrom, loadEditContext, loadEncrypted, loadFromDatabase, loadSalonDataset } = await import("./data.server");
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

  it("passes the row metadata (versions) through untouched when the database sends it", async () => {
    const meta = { hvac_units: { "u-1": { version: 2, origin: "manual", updated_by: "x", updated_at: "2026-10-30T00:00:00Z" } } };
    const data = { ...makeFixture(), meta };
    const result = await loadFromDatabase(client({ id: "u1" }, { data, error: null }));
    expect(result).toEqual({ status: "ok", data });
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

  it("opens the encrypted copy only with the matching private key, without exposing partial data", () => {
    const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
    const der = (k: ReturnType<typeof pair>) => ({
      pub: k.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
      priv: k.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
    });
    const mine = der(pair());
    const other = der(pair());
    const file = encryptDataset(JSON.stringify(makeFixture()), mine.pub);
    expect(file.ciphertext).not.toContain("Testville");
    expect(loadEncrypted(mine.priv, file)).toEqual({ status: "ok", data: makeFixture() });
    expect(loadEncrypted(other.priv, file).status).toBe("invalid");
    expect(loadEncrypted(undefined, file)).toEqual({ status: "missing" });
    expect(loadEncrypted(mine.priv, { ...file, ciphertext: file.ciphertext.slice(4) }).status).toBe("invalid");
    expect(loadEncrypted(mine.priv, { ...file, keyId: "0000000000000000" }).status).toBe("invalid");
  });

  it("works with a key pair made by a browser's Web Crypto (the key generator page)", async () => {
    const pair = await crypto.subtle.generateKey(
      { name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["encrypt", "decrypt"],
    );
    const pub = Buffer.from(await crypto.subtle.exportKey("spki", pair.publicKey)).toString("base64");
    const priv = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
    expect(loadEncrypted(priv, encryptDataset(JSON.stringify(makeFixture()), pub))).toEqual({ status: "ok", data: makeFixture() });
  });

  it("matches what tools/salon-import/encrypt-dataset.mjs writes, and refuses a key that is not the expected one", async () => {
    const k = generateKeyPairSync("rsa", { modulusLength: 3072 });
    const pub = path.join(dir, "pub.txt");
    const out = path.join(dir, "enc.json");
    await writeFile(pub, k.publicKey.export({ type: "spki", format: "der" }).toString("base64"));
    const script = (...extra: string[]) => execFileSync("node", ["tools/salon-import/encrypt-dataset.mjs", "--public-key", pub, "--in", file, "--out", out, ...extra], { encoding: "utf8", stdio: "pipe" });

    expect(() => script("--fingerprint", "0123456789abcdef")).toThrow(/Fingerprint mismatch/);
    await expect(readFile(out)).rejects.toThrow();

    const printed = script();
    const written = JSON.parse(await readFile(out, "utf8"));
    expect(script("--fingerprint", written.keyId.toUpperCase())).toContain("matches the fingerprint");
    expect(printed).toContain(`for key ${written.keyId}`);
    expect(printed).toContain(`content ${contentChecksum(await readFile(file, "utf8"))}`);
    expect(loadEncrypted(k.privateKey.export({ type: "pkcs8", format: "pem" }).toString(), written)).toEqual({ status: "ok", data: makeFixture() });

    const small = generateKeyPairSync("rsa", { modulusLength: 2048 });
    await writeFile(pub, small.publicKey.export({ type: "spki", format: "der" }).toString("base64"));
    expect(() => script()).toThrow(/at least 3072 bits/);
  });

  it("logs only the key fingerprint and a checksum, never the key or the data", () => {
    const k = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const priv = k.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
    const json = JSON.stringify(makeFixture());
    const enc = encryptDataset(json, k.publicKey.export({ type: "spki", format: "der" }).toString("base64"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    loadEncrypted(priv, enc);
    loadEncrypted(priv, { ...enc, tag: Buffer.alloc(16).toString("base64") });
    loadEncrypted("not a key", enc);
    const lines = [...log.mock.calls, ...err.mock.calls].map((c) => c.join(" ")).join("\n");
    expect(err).toHaveBeenCalledTimes(2);
    expect(lines).not.toContain(priv.slice(40, 80));
    expect(lines).not.toContain("Testville");
    expect(lines).not.toContain(enc.ciphertext.slice(0, 24));
    log.mockRestore();
    err.mockRestore();
  });

  it("reads the private file locally but never on Production", async () => {
    expect((await loadSalonDataset({ SALON_DATA_FILE: file })).status).toBe("ok");
    expect((await loadSalonDataset({ SALON_DATA_FILE: file, VERCEL_ENV: "production" })).status).toBe("blocked");
    expect(await loadSalonDataset({ SALON_DATA_FILE: path.join(dir, "absent.json") })).toEqual({ status: "missing" });
  });
});

describe("editContextFrom", () => {
  const rpcs = (roles: unknown, names: unknown = {}, rolesError: unknown = null) => ({
    rpc: async (fn: string) => (fn === "hub_my_roles" ? { data: roles, error: rolesError } : { data: names, error: null }),
  });

  it("lets editors and admins edit, and passes the display names on", async () => {
    expect(await editContextFrom(rpcs(["salon_editor", "salon_viewer"], { u1: "Edie" }))).toEqual({ canEdit: true, isAdmin: false, names: { u1: "Edie" } });
    expect(await editContextFrom(rpcs(["hub_admin"]))).toMatchObject({ canEdit: true, isAdmin: true });
  });

  it("viewers and people without a role get no controls", async () => {
    expect((await editContextFrom(rpcs(["salon_viewer"]))).canEdit).toBe(false);
    expect((await editContextFrom(rpcs([]))).canEdit).toBe(false);
  });

  it("does not hand the Hub directory to salon-only or Maintenance salon viewers", async () => {
    expect((await editContextFrom(rpcs(["salon_viewer"], { u1: "Kim Keller", u2: "Everyone Else" }))).names).toEqual({});
    expect((await editContextFrom(rpcs(["salon_viewer", "meeting_maintenance"], { u1: "Cory Frasier", u2: "Everyone Else" }))).names).toEqual({});
    expect((await editContextFrom(rpcs(["salon_viewer", "meeting_leadership"], { u1: "Marissa Lempka" }))).names).toEqual({ u1: "Marissa Lempka" });
    expect((await editContextFrom(rpcs(["hub_admin"], { u1: "Pau" }))).names).toEqual({ u1: "Pau" });
  });

  it("hides the controls when the lookup fails", async () => {
    expect((await editContextFrom(rpcs(["salon_editor"], {}, { code: "500" }))).canEdit).toBe(false);
    expect(await editContextFrom({ rpc: async () => { throw new Error("down"); } })).toEqual({ canEdit: false, isAdmin: false, names: {} });
  });

  it("drops names that are not text", async () => {
    expect((await editContextFrom(rpcs(["salon_editor"], { u1: "Edie", u2: 5 }))).names).toEqual({ u1: "Edie" });
  });

  it("no editing outside the database source", async () => {
    expect(await loadEditContext({ SALON_DATA_SOURCE: "sample" })).toEqual({ canEdit: false, isAdmin: false, names: {} });
    expect(await loadEditContext({ SALON_DATA_SOURCE: "supabase" })).toEqual({ canEdit: false, isAdmin: false, names: {} });
  });
});
