import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { IncomingMessage } from "node:http";
import { MAX_ATTACHMENT_BYTES, RESEND_CALL_TIMEOUT_MS } from "./limits";

/**
 * Downloads the attachment from the address Resend's API gave us, treating that address as untrusted (it is a URL we did not write):
 *  - https only, no credentials in the URL, a real host name (no IP literal), optional strict host allow-list (REPORTING_ATTACHMENT_HOSTS);
 *  - the address the name RESOLVES TO is checked at connect time (the check is the socket's own lookup, so a DNS answer cannot change
 *    between check and use): loopback, private, link-local (including cloud metadata 169.254.169.254), carrier-grade NAT, multicast,
 *    documentation, unique-local and IPv6-embedded private addresses are refused;
 *  - redirects are followed at most twice and only to https on the SAME host name, each hop re-checked; anything else is refused;
 *  - the body is streamed and the connection destroyed the moment it passes the byte cap; time is capped too.
 * Only fixed reason codes leave this module: never a URL, host, address or byte.
 */
export class DownloadError extends Error {
  constructor(readonly reason: "url_refused" | "address_refused" | "redirect_refused" | "http_status" | "too_large" | "timeout" | "network") {
    super(reason);
    this.name = "DownloadError";
  }
}

/** True for any address that must never be fetched from a server-side request. */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return privateV4(ip.split(".").map(Number));
  if (kind === 6) {
    const bytes = parseV6(ip);
    if (!bytes) return true; // unparseable: refuse
    const embedded = (offset: number) => privateV4([bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]]);
    const allZeroTo = (n: number) => bytes.slice(0, n).every((b) => b === 0);
    if (allZeroTo(15) && (bytes[15] === 0 || bytes[15] === 1)) return true; // :: and ::1
    if (allZeroTo(10) && bytes[10] === 0xff && bytes[11] === 0xff) return embedded(12); // ::ffff:a.b.c.d (IPv4-mapped)
    if (allZeroTo(12)) return true; // ::a.b.c.d (deprecated IPv4-compatible)
    if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b && bytes.slice(4, 12).every((b) => b === 0)) return embedded(12); // 64:ff9b::/96 NAT64
    if ((bytes[0] & 0xfe) === 0xfc) return true; // fc00::/7 unique local
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true; // fe80::/10 link-local
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0xc0) return true; // fec0::/10 site-local (deprecated)
    if (bytes[0] === 0xff) return true; // multicast
    if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x0d && bytes[3] === 0xb8) return true; // 2001:db8::/32 documentation
    if (bytes[0] === 0x20 && bytes[1] === 0x02) return embedded(2); // 2002::/16 6to4 embeds an IPv4
    if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) return true; // 2001::/32 Teredo
    return false;
  }
  return true; // not an IP at all: refuse
}

function privateV4([a, b, c]: number[]): boolean {
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) || (a === 192 && b === 0 && c === 2) ||
    (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)
  );
}

function parseV6(ip: string): number[] | null {
  let text = ip.split("%")[0];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) {
    const p = v4[1].split(".").map(Number);
    text = text.slice(0, -v4[1].length) + ((p[0] << 8) | p[1]).toString(16) + ":" + ((p[2] << 8) | p[3]).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    const n = parseInt(g || "0", 16);
    if (!/^[0-9a-f]{1,4}$/i.test(g || "0") || Number.isNaN(n)) return null;
    out.push((n >> 8) & 0xff, n & 0xff);
  }
  return out;
}

export type Resolver = (hostname: string, options: { all: true }, cb: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;

/** A `lookup` for the socket: resolves, then refuses the connection if ANY answer is a private address. */
export function makeSafeLookup(resolve: Resolver = dnsLookup as unknown as Resolver) {
  return (hostname: string, options: unknown, callback: (err: Error | null, address?: string | LookupAddress[], family?: number) => void) => {
    resolve(hostname, { all: true }, (err, addresses) => {
      if (err || addresses.length === 0) return callback(new DownloadError("network"));
      if (addresses.some((a) => isPrivateAddress(a.address))) return callback(new DownloadError("address_refused"));
      const wantsAll = typeof options === "object" && options !== null && (options as { all?: boolean }).all;
      return wantsAll ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

/** Optional strict allow-list: each entry is an exact host or a suffix starting with a dot (".example.com"). Empty = no extra restriction. */
export function hostAllowed(hostname: string, allowed: readonly string[]): boolean {
  if (allowed.length === 0) return true;
  const host = hostname.toLowerCase();
  return allowed.some((rule) => (rule.startsWith(".") ? host.endsWith(rule.toLowerCase()) : host === rule.toLowerCase()));
}

/** The URL checks that need no network. Returns the parsed URL or null. */
export function checkDownloadUrl(raw: string, allowedHosts: readonly string[] = []): URL | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
  const host = url.hostname.toLowerCase();
  if (isIP(host) || host.startsWith("[") || host === "localhost" || !host.includes(".") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return null;
  if (!hostAllowed(host, allowedHosts)) return null;
  return url;
}

export interface DownloadOptions {
  maxBytes?: number;
  timeoutMs?: number;
  allowedHosts?: readonly string[];
  /** Tests inject a transport and resolver; production uses node:https and the system resolver. */
  request?: typeof httpsRequest;
  lookup?: ReturnType<typeof makeSafeLookup>;
}

const MAX_REDIRECTS = 2;

export async function safeDownload(rawUrl: string, options: DownloadOptions = {}): Promise<Uint8Array> {
  const maxBytes = options.maxBytes ?? MAX_ATTACHMENT_BYTES;
  const deadline = Date.now() + (options.timeoutMs ?? RESEND_CALL_TIMEOUT_MS);
  const lookup = options.lookup ?? makeSafeLookup();
  const request = options.request ?? httpsRequest;
  const allowed = options.allowedHosts ?? [];
  const first = checkDownloadUrl(rawUrl, allowed);
  if (!first) throw new DownloadError("url_refused");
  let url: URL = first;
  const firstHost = first.hostname.toLowerCase();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await get(url, request, lookup, deadline - Date.now());
    const status = response.statusCode ?? 0;
    if (status >= 300 && status < 400) {
      const location = response.headers.location;
      response.destroy();
      let next: URL | null = null;
      try { next = typeof location === "string" ? checkDownloadUrl(new URL(location, url).toString(), allowed) : null; } catch { next = null; }
      if (!next || next.hostname.toLowerCase() !== firstHost || hop === MAX_REDIRECTS) throw new DownloadError("redirect_refused");
      url = next;
      continue;
    }
    if (status !== 200) { response.destroy(); throw new DownloadError("http_status"); }
    const declared = Number(response.headers["content-length"]);
    if (Number.isFinite(declared) && declared > maxBytes) { response.destroy(); throw new DownloadError("too_large"); }
    return readCapped(response, maxBytes, deadline - Date.now());
  }
  throw new DownloadError("redirect_refused");
}

function get(url: URL, request: typeof httpsRequest, lookup: ReturnType<typeof makeSafeLookup>, remainingMs: number): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    if (remainingMs <= 0) return reject(new DownloadError("timeout"));
    const req = request(url, { method: "GET", lookup: lookup as never, headers: { accept: "*/*", "accept-encoding": "identity" }, timeout: remainingMs }, resolve);
    req.on("timeout", () => { req.destroy(); reject(new DownloadError("timeout")); });
    req.on("error", (error) => reject(error instanceof DownloadError ? error : (error as { cause?: unknown }).cause instanceof DownloadError ? (error as { cause: DownloadError }).cause : new DownloadError("network")));
    req.end();
  });
}

function readCapped(response: IncomingMessage, maxBytes: number, remainingMs: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let received = 0;
    const timer = setTimeout(() => { response.destroy(); reject(new DownloadError("timeout")); }, Math.max(remainingMs, 1));
    response.on("data", (chunk: Buffer) => {
      received += chunk.length;
      if (received > maxBytes) { clearTimeout(timer); response.destroy(); reject(new DownloadError("too_large")); return; }
      chunks.push(chunk);
    });
    response.on("end", () => { clearTimeout(timer); resolve(new Uint8Array(Buffer.concat(chunks))); });
    response.on("error", () => { clearTimeout(timer); reject(new DownloadError("network")); });
    response.on("aborted", () => { clearTimeout(timer); reject(new DownloadError("network")); });
  });
}
