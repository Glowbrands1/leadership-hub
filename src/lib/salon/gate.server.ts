import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Shared-password access to Salon Details until the Leadership Hub Login Center
 * exists. The password is SALON_PASSWORD (set in Vercel, never in the code). A
 * correct entry earns a signed cookie scoped to /salon; the signing key is derived
 * from the password, so changing the password locks everyone out at once.
 */
export const GATE_COOKIE = "salon_access";
export const GATE_MAX_AGE = 7 * 24 * 60 * 60;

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

/** Where to return after unlocking: only a Salon Details address on this site. */
export function safeReturnPath(next: unknown): string {
  const value = typeof next === "string" ? next : "";
  return /^\/salon(\/details)?(\?[\w\-.=&%+]*)?$/.test(value) ? value : "/salon";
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
  now = Date.now(),
): Promise<{ status: 303 | 403; location?: string; token?: string }> {
  if (!sameOrigin) return { status: 403 };
  const back = safeReturnPath(form.get("next"));
  const password = env.SALON_PASSWORD;
  const input = String(form.get("password") ?? "").slice(0, 200);
  if (!password || !passwordMatches(input, password)) {
    await new Promise((r) => setTimeout(r, 800)); // slow down guessing
    return { status: 303, location: `${back}${back.includes("?") ? "&" : "?"}unlock=failed` };
  }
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
  return tokenValid(token, password, now) ? { status: "open" } : { status: "locked" };
}
