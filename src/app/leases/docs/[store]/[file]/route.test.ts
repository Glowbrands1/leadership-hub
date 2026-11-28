import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const call = (store: string, file: string) => GET(new Request("http://hub.test/x"), { params: Promise.resolve({ store, file }) });

describe("lease document route", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("serves a listed PDF inline when hub sign-in is on", async () => {
    vi.stubEnv("SALON_DATA_SOURCE", "supabase");
    vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY", "pk");
    const res = await call("bellevue", "2-1-commencement-letter-10-12-20.pdf");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/^inline/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("%PDF");
  });

  it("refuses files that are not listed, and path tricks", async () => {
    vi.stubEnv("SALON_DATA_SOURCE", "supabase");
    vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY", "pk");
    expect((await call("bellevue", "../../lease-book.json")).status).toBe(404);
    expect((await call("dodge", "2-1-commencement-letter-10-12-20.pdf")).status).toBe(404);
    expect((await call("nowhere", "x.pdf")).status).toBe(404);
  });

  it("answers 404 (not a crash) for a store name that is an Object property, such as constructor", async () => {
    vi.stubEnv("SALON_DATA_SOURCE", "supabase");
    vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY", "pk");
    for (const store of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      const res = await call(store, "x.pdf");
      expect(res.status).toBe(404);
    }
  });

  it("serves nothing on a deployment without hub sign-in", async () => {
    vi.stubEnv("SALON_DATA_SOURCE", "fixture");
    vi.stubEnv("NODE_ENV", "production");
    expect((await call("bellevue", "2-1-commencement-letter-10-12-20.pdf")).status).toBe(404);
  });
});
