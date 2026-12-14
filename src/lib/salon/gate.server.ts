import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Shared-password access to Salon Details until the Leadership Hub Login Center
 * exists. The password is SALON_PASSWORD (set in Vercel, never in the code). A
 * correct entry earns a signed cookie for the whole site (Salon Details at /salon and the STC Lease Book at
 * /leases/stc both need it; other pages ignore it); the signing key is derived
 * from the password, so changing the password locks everyone out at once.
 */
export const GATE_COOKIE = "salon_access";
export const GATE_MAX_AGE = 7 * 24 * 60 * 60;
/**
 * Shorter passwords are refused outright: the gate stays locked until a longer one is set.
 * Use a generated passphrase (the key generator page makes one), not a chosen word.
 */
export const MIN_PASSWORD_LENGTH = 20;
/** Wrong guesses allowed per address within the window before it is locked out for the window. */
export const MAX_FAILURES = 5;
export const FAILURE_WINDOW_MS = 15 * 60 * 1000;

type Env = Record<string, string | undefined>;
export type Access = { status: "open" } | { status: "locked" } | { status: "misconfigured"; reason: string };

const signingKey = (password: string) => createHmac("sha256", "leadership-hub/salon-gate/v1").update(password).digest();
const digest = (s: string) => createHash("sha256").update(s).digest();

export function passwordMatches(input: string, password: string): boolean {
  return timingSafeEqual(digest(input), digest(password));
}

export function issueToken(password: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + GATE_MAX_AGE;
  return `${exp}.${createHmac("sha256", signingKey(password)).update(String(exp)).digest("base64url")}`;
}

export function tokenValid(token: string | undefined, password: string, now = Date.now()): boolean {
  const [exp, mac] = (token ?? "").split(".");
  if (!exp || !mac || !/^\d+$/.test(exp) || Number(exp) * 1000 <= now) return false;
  const expected = createHmac("sha256", signingKey(password)).update(exp).digest();
  const given = Buffer.from(mac, "base64url");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Failed attempts per client address. Kept in each server instance's memory, so it
// stops a single client hammering the form; the long password is what makes
// guessing hopeless overall (and a Vercel Firewall rate limit can be added on top).
const failures = new Map<string, { count: number; first: number }>();

export function lockedOut(client: string, now = Date.now()): boolean {
  const f = failures.get(client);
  if (f && now - f.first > FAILURE_WINDOW_MS) failures.delete(client);
  return (failures.get(client)?.count ?? 0) >= MAX_FAILURES;
}

function recordFailure(client: string, now: number) {
  const f = failures.get(client);
  if (!f || now - f.first > FAILURE_WINDOW_MS) failures.set(client, { count: 1, first: now });
  else f.count += 1;
  if (failures.size > 10_000) failures.delete(failures.keys().next().value!);
}

export const resetFailuresForTests = () => failures.clear();

/** Where to return after unlocking: only a Salon Details or STC Lease Book address on this site. */
export function safeReturnPath(next: unknown): string {
  const value = typeof next === "string" ? next : "";
  return /^\/(salon(\/details)?|leases\/stc)(\?[\w\-.=&%+]*)?$/.test(value) ? value : "/salon";
}

/**
 * Handles the password form (POST /salon/unlock). A plain HTML form and a redirect,
 * so the page needs no extra JavaScript. Returns where to send the browser and,
 * when the password matched, the access cookie to set.
 */
export async function handleUnlock(
  form: FormData,
  sameOrigin: boolean,
  env: Env,
  client = "unknown",
  now = Date.now(),
  delayMs = 800,
): Promise<{ status: 303 | 403; location?: string; token?: string }> {
  if (!sameOrigin) return { status: 403 };
  const back = safeReturnPath(form.get("next"));
  const marker = (m: string) => `${back}${back.includes("?") ? "&" : "?"}unlock=${m}`;
  // A locked-out address is not even checked, so guesses during the lockout learn nothing.
  if (lockedOut(client, now)) return { status: 303, location: marker("locked") };
  const password = env.SALON_PASSWORD;
  const input = String(form.get("password") ?? "").slice(0, 200);
  if (!password || password.length < MIN_PASSWORD_LENGTH || !passwordMatches(input, password)) {
    recordFailure(client, now);
    await new Promise((r) => setTimeout(r, delayMs)); // slow down guessing
    return { status: 303, location: marker(lockedOut(client, now) ? "locked" : "failed") };
  }
  failures.delete(client);
  return { status: 303, location: back, token: issueToken(password, now) };
}

/**
 * Whether this request may see Salon Details. The fictional sample set and the
 * database (which checks each person itself) need no password. Real data does
 * whenever SALON_PASSWORD is set, and the encrypted copy is never shown without it.
 */
export function salonAccess(env: Env, token: string | undefined, now = Date.now()): Access {
  const source = env.SALON_DATA_SOURCE;
  if (source === "sample" || source === "supabase") return { status: "open" };
  const password = env.SALON_PASSWORD;
  if (!password) {
    return source === "encrypted"
      ? { status: "misconfigured", reason: "Salon Details is locked: no access password is configured for this environment." }
      : { status: "open" };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { status: "misconfigured", reason: `Salon Details is locked: its password must be at least ${MIN_PASSWORD_LENGTH} characters. Set a longer one in Vercel.` };
  }
  return tokenValid(token, password, now) ? { status: "open" } : { status: "locked" };
}
