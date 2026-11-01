import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { DownloadError, hostAllowed, isPrivateAddress, makeSafeLookup, safeDownload, type DownloadOptions } from "./safe-download";
import { connectionConfig } from "./ingest-client";
import { loadInboundConfig } from "./config";

describe("private address detection", () => {
  it.each([
    "0.0.0.0", "10.1.2.3", "127.0.0.1", "127.8.8.8", "169.254.169.254", "169.254.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.1", "100.64.0.1", "100.127.255.255",
    "192.0.0.8", "192.0.2.1", "198.18.0.1", "198.51.100.7", "203.0.113.9", "224.0.0.1", "239.255.255.250", "240.0.0.1", "255.255.255.255",
    "::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "fe80::1%eth0", "ff02::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "::ffff:10.0.0.1", "::ffff:7f00:1",
    "64:ff9b::a9fe:a9fe", "2001:db8::1", "2002:a9fe:a9fe::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "::127.0.0.1", "not-an-ip", "",
  ])("refuses %s", (ip) => expect(isPrivateAddress(ip), ip).toBe(true));

  it.each(["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.0.1", "172.32.0.1", "100.63.255.255", "100.128.0.1", "169.253.1.1", "192.169.0.1", "198.20.0.1", "2606:4700:4700::1111", "2a00:1450:4009:81f::200e", "::ffff:8.8.8.8"])(
    "allows the public address %s", (ip) => expect(isPrivateAddress(ip), ip).toBe(false));
});

describe("safe lookup (the socket's own resolution)", () => {
  const resolverFor = (...addresses: string[]) => (_h: string, _o: { all: true }, cb: (e: null, a: { address: string; family: number }[]) => void) =>
    cb(null, addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));
  const run = (resolver: ReturnType<typeof resolverFor>, options: unknown = { all: true }) =>
    new Promise<{ err: Error | null; address?: unknown }>((resolve) => makeSafeLookup(resolver as never)("files.example.test", options, (err, address) => resolve({ err, address })));

  it("accepts a public answer and refuses if ANY answer is private (a name cannot be pointed at the metadata address)", async () => {
    expect((await run(resolverFor("93.184.216.34"))).err).toBeNull();
    expect(((await run(resolverFor("93.184.216.34"), {})).address)).toBe("93.184.216.34");
    const mixed = await run(resolverFor("93.184.216.34", "169.254.169.254"));
    expect((mixed.err as DownloadError).reason).toBe("address_refused");
    expect(((await run(resolverFor("::1"))).err as DownloadError).reason).toBe("address_refused");
    expect(((await run(resolverFor())).err as DownloadError).reason).toBe("network");
  });
});

describe("host allow-list", () => {
  it("is exact or by dot-suffix, and empty means no extra restriction", () => {
    expect(hostAllowed("a.b.com", [])).toBe(true);
    expect(hostAllowed("files.resend.example", ["files.resend.example"])).toBe(true);
    expect(hostAllowed("x.files.resend.example", [".resend.example"])).toBe(true);
    expect(hostAllowed("evilresend.example", [".resend.example"])).toBe(false);
    expect(hostAllowed("resend.example.evil.test", [".resend.example"])).toBe(false);
  });
});

// A fake https transport: each call answers with the next scripted response.
type Scripted = { status: number; headers?: Record<string, string>; chunks?: Buffer[]; hang?: boolean };
function transport(script: Scripted[]) {
  const seen: string[] = [];
  let destroyed = 0;
  const request = ((url: URL, _opts: unknown, cb: (res: Readable) => void) => {
    const next = script.shift()!;
    seen.push(String(url));
    const req = new EventEmitter() as EventEmitter & { end(): void; destroy(): void };
    req.destroy = () => { destroyed += 1; };
    req.end = () => {
      if (next.hang) { setTimeout(() => req.emit("timeout"), 5); return; }
      const res = Readable.from(next.chunks ?? [], { objectMode: false }) as Readable & { statusCode: number; headers: Record<string, string> };
      res.statusCode = next.status;
      res.headers = next.headers ?? {};
      const originalDestroy = res.destroy.bind(res);
      res.destroy = ((error?: Error) => { destroyed += 1; return originalDestroy(error); }) as typeof res.destroy;
      cb(res);
    };
    return req;
  }) as unknown as NonNullable<DownloadOptions["request"]>;
  return { request, seen, destroyed: () => destroyed };
}
const options = (t: ReturnType<typeof transport>, extra: DownloadOptions = {}): DownloadOptions => ({ request: t.request, lookup: makeSafeLookup(((_h: string, _o: unknown, cb: (e: null, a: { address: string; family: number }[]) => void) => cb(null, [{ address: "93.184.216.34", family: 4 }])) as never), ...extra });
const reason = async (p: Promise<unknown>) => { try { await p; return "no error"; } catch (e) { return (e as DownloadError).reason; } };

describe("guarded download", () => {
  it("returns the bytes of a 200 answer", async () => {
    const t = transport([{ status: 200, chunks: [Buffer.from("abc"), Buffer.from("def")] }]);
    expect(Buffer.from(await safeDownload("https://files.example.test/a", options(t))).toString()).toBe("abcdef");
  });

  it("refuses unsafe URLs before any request is made", async () => {
    const t = transport([]);
    for (const bad of ["http://files.example.test/a", "https://169.254.169.254/x", "https://files.example.test:444/a", "https://u:p@files.example.test/a"]) {
      expect(await reason(safeDownload(bad, options(t))), bad).toBe("url_refused");
    }
    expect(await reason(safeDownload("https://files.example.test/a", options(t, { allowedHosts: ["other.example.test"] })))).toBe("url_refused");
    expect(t.seen).toHaveLength(0);
  });

  it("stops and destroys the connection the moment the body passes the cap, whatever the headers claimed", async () => {
    const t = transport([{ status: 200, headers: { "content-length": "5" }, chunks: [Buffer.alloc(600), Buffer.alloc(600), Buffer.alloc(600)] }]);
    expect(await reason(safeDownload("https://files.example.test/a", options(t, { maxBytes: 1000 })))).toBe("too_large");
    expect(t.destroyed()).toBeGreaterThan(0);
    const declared = transport([{ status: 200, headers: { "content-length": "5000" }, chunks: [Buffer.alloc(10)] }]);
    expect(await reason(safeDownload("https://files.example.test/a", options(declared, { maxBytes: 1000 })))).toBe("too_large");
  });

  it("refuses non-200 answers", async () => {
    expect(await reason(safeDownload("https://files.example.test/a", options(transport([{ status: 403 }]))))).toBe("http_status");
    expect(await reason(safeDownload("https://files.example.test/a", options(transport([{ status: 500 }]))))).toBe("http_status");
  });

  it("follows at most two redirects, only on the same host name over https; any other redirect is refused", async () => {
    const ok = transport([{ status: 302, headers: { location: "/b" } }, { status: 301, headers: { location: "https://files.example.test/c" } }, { status: 200, chunks: [Buffer.from("x")] }]);
    expect(Buffer.from(await safeDownload("https://files.example.test/a", options(ok))).toString()).toBe("x");
    const other = transport([{ status: 302, headers: { location: "https://elsewhere.example.test/b" } }]);
    expect(await reason(safeDownload("https://files.example.test/a", options(other)))).toBe("redirect_refused");
    const metadata = transport([{ status: 302, headers: { location: "https://169.254.169.254/latest/meta-data" } }]);
    expect(await reason(safeDownload("https://files.example.test/a", options(metadata)))).toBe("redirect_refused");
    const downgrade = transport([{ status: 302, headers: { location: "http://files.example.test/b" } }]);
    expect(await reason(safeDownload("https://files.example.test/a", options(downgrade)))).toBe("redirect_refused");
    const loop = transport([{ status: 302, headers: { location: "/b" } }, { status: 302, headers: { location: "/c" } }, { status: 302, headers: { location: "/d" } }]);
    expect(await reason(safeDownload("https://files.example.test/a", options(loop)))).toBe("redirect_refused");
    const noLocation = transport([{ status: 302 }]);
    expect(await reason(safeDownload("https://files.example.test/a", options(noLocation)))).toBe("redirect_refused");
  });

  it("gives up on a connection that never answers", async () => {
    expect(await reason(safeDownload("https://files.example.test/a", options(transport([{ status: 200, hang: true }]), { timeoutMs: 1000 })))).toBe("timeout");
  });
});

describe("database connection settings", () => {
  const url = "postgresql://reporting_ingest.projref:p%40ss%2Fword@pooler.example.test:6543/postgres?sslmode=require&sslrootcert=/tmp/x";
  it("parses the URL itself and always verifies the server certificate, whatever the URL says", () => {
    const config = connectionConfig(url, null);
    expect(config).toMatchObject({ host: "pooler.example.test", port: 6543, user: "reporting_ingest.projref", password: "p@ss/word", database: "postgres" });
    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    expect(connectionConfig("postgresql://u:p@h.example.test/db?sslmode=disable", "CA").ssl).toEqual({ rejectUnauthorized: true, ca: "CA" });
    expect(config.statement_timeout).toBeLessThanOrEqual(60_000);
    expect(config.connectionTimeoutMillis).toBeLessThanOrEqual(10_000);
  });
  it("refuses a URL that is not a postgres URL without echoing it", () => {
    let message = "";
    try { connectionConfig("https://secret-host.example.test/x", null); } catch (e) { message = String((e as Error).message); }
    expect(message).toBe("ingest_unavailable");
  });
});

describe("optional settings fail closed when malformed", () => {
  const base = {
    REPORTING_RESEND_WEBHOOK_SECRET: "whsec_c3ludGhldGlj", REPORTING_RESEND_API_KEY: "k", REPORTING_INGEST_DB_URL: "postgresql://u:p@h.example.test/db?sslmode=require",
    REPORTING_FAMILIES_ENABLED: "sales_totals", REPORTING_SALES_TOTALS_SENDERS: "a@example.test",
  };
  it("accepts a certificate and a host allow-list, refuses junk for either", () => {
    expect(loadInboundConfig({ ...base, REPORTING_INGEST_DB_CA: "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----", REPORTING_ATTACHMENT_HOSTS: ".example.test, files.other.test" })).toMatchObject({ attachmentHosts: [".example.test", "files.other.test"] });
    expect(loadInboundConfig({ ...base, REPORTING_INGEST_DB_CA: "not a certificate" })).toBeNull();
    expect(loadInboundConfig({ ...base, REPORTING_ATTACHMENT_HOSTS: "http://x.test" })).toBeNull();
    expect(loadInboundConfig({ ...base, REPORTING_ATTACHMENT_HOSTS: "*" })).toBeNull();
    expect(loadInboundConfig(base)).toMatchObject({ attachmentHosts: [], ingestDbCa: null });
  });
});
