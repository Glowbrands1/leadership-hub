/**
 * Sign-in rules for the Leadership Hub. Pure functions, so the request proxy, the
 * login action and the tests all use the same decisions.
 *
 * Sign-in is on when the Hub reads Salon Details from Supabase
 * (SALON_DATA_SOURCE=supabase) and the Hub-specific Supabase settings exist. Every
 * other mode (sample, encrypted, private file) keeps working without an account.
 * HUB_AUTH=required makes a missing setting an error (503) instead of an open site.
 * The database, not this file, decides who may read or change data.
 */
type Env = Record<string, string | undefined>;

export function hubAuthEnabled(env: Env): boolean {
  return env.SALON_DATA_SOURCE === "supabase" && !!env.LEADERSHIP_HUB_SUPABASE_URL && !!env.LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY;
}

/** Sign-in must be on, but its settings are missing: serve nothing rather than an ungated site. */
export function hubAuthMisconfigured(env: Env): boolean {
  return env.HUB_AUTH === "required" && !hubAuthEnabled(env);
}

const FALLBACK = "/salon";

/**
 * Where to go after signing in: only a path on this site, never another address.
 * Parsed as a URL so dot segments and slashes cannot turn it into "//other.host".
 */
export function safeNextPath(next: unknown): string {
  const value = typeof next === "string" ? next : "";
  if (!value.startsWith("/") || /\/\/|\\|\/\.\.?(\/|$)|[\x00-\x1f\x7f]/.test(value)) return FALLBACK;
  let url: URL;
  try {
    url = new URL(value, "http://hub.invalid");
  } catch {
    return FALLBACK;
  }
  if (url.origin !== "http://hub.invalid" || url.pathname.startsWith("//") || url.pathname.startsWith("/login")) return FALLBACK;
  return url.pathname + url.search;
}

/**
 * The session cookie is only ever used by the server (there is no browser Supabase
 * client), so scripts never need to read it.
 */
export function hardenCookie<T extends object>(options: T | undefined, env: Env): T & { httpOnly: true; secure: boolean; sameSite: "lax"; path: string } {
  return { ...(options as T), httpOnly: true, secure: env.NODE_ENV === "production" && env.HUB_INSECURE_COOKIES !== "1", sameSite: "lax", path: "/" };
}

/**
 * Whether a sign-out POST came from this site: the Origin header must name the host
 * the browser used (as the proxy or platform reports it), or the browser must say
 * the request is same-origin.
 */
export function sameSiteRequest(headers: Headers): boolean {
  if (headers.get("sec-fetch-site") === "same-origin") return true;
  const origin = headers.get("origin");
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!origin || !host) return false;
  try {
    const o = new URL(origin);
    const proto = headers.get("x-forwarded-proto");
    return o.host === host && (!proto || o.protocol === `${proto.split(",")[0].trim()}:`);
  } catch {
    return false;
  }
}

const OPEN_PATHS = ["/login", "/logout", "/no-access"];
const isOpen = (path: string) => OPEN_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

/** Where a meetings-only person lives. */
export const MANAGER_HOME = "/meetings";

/**
 * A "meetings-only" person: signed in with at least one role and every role is a meeting role
 * (meeting_*). Anyone with hub_admin, a salon_* role or any other role is not, so admins and
 * existing roles behave exactly as before.
 */
export function isManagerOnly(roles: readonly string[] | null | "error"): boolean {
  return Array.isArray(roles) && roles.length > 0 && roles.every((r) => r.startsWith("meeting_"));
}

/**
 * Salon Details people Pau limited to Salon, Leases and AI Training.
 * Group A holds only `salon_viewer`. Group B holds `salon_viewer` and `meeting_maintenance` and may
 * also open the Maintenance L10. Anyone with another role (hub_admin, a leadership meeting, an editor)
 * is not limited, so their pages stay as they are.
 */
export function isLimitedHubUser(roles: readonly string[] | null | "error"): boolean {
  return Array.isArray(roles) && roles.includes("salon_viewer") && roles.every((r) => r === "salon_viewer" || r === "meeting_maintenance");
}

/** Where a limited person lands when a page is outside the pages Pau approved. */
export const LIMITED_HOME = "/salon";

/** The sidebar that matches these roles. "full" is admins and leadership. */
export type HubNavMode = "full" | "managers" | "salon" | "maintenance";

export function hubNavMode(roles: readonly string[] | null | "error"): HubNavMode {
  if (!Array.isArray(roles)) return "full";
  if (isManagerOnly(roles)) return "managers";
  if (!isLimitedHubUser(roles)) return "full";
  return roles.includes("meeting_maintenance") ? "maintenance" : "salon";
}

const MAINTENANCE_MEETING = "/meetings/maintenance";

/** Pages a limited person may open. Group B (meeting_maintenance) also gets the Maintenance L10, its calendar and its recaps. */
export function isLimitedPath(path: string, roles: readonly string[]): boolean {
  if (under(path, "/salon") || under(path, "/leases") || under(path, AI_TRAINING_PATH)) return true;
  if (path === PASSWORD_PATH || NOTIFICATION_PATHS.includes(path) || under(path, "/assistant-questions")) return true;
  if (!roles.includes("meeting_maintenance")) return false;
  if (path === MANAGER_HOME || path === "/meetings/calendar" || path === "/meetings/recaps") return true;
  return under(path, MAINTENANCE_MEETING);
}

/**
 * The question log filter. Limited people, and a failed role lookup, read only their own rows.
 * Null means the team's log: admins and leadership, unchanged.
 */
export function questionLogUserFilter(roles: readonly string[] | null | "error", userId: string | null): string | null {
  if (!userId) return null;
  if (roles === "error" || isLimitedHubUser(roles)) return userId;
  return null;
}

/** Everyone signed in may change their own password; this exact page is the only one outside /meetings a meetings-only person may open. */
export const PASSWORD_PATH = "/account/password";

/** Notifications are for everyone signed in, meetings-only people included: exactly these two pages. */
export const NOTIFICATION_PATHS = ["/notifications", "/notifications/settings"];

/** AI Training is for everyone signed in, meetings-only people included (the owner's choice, 30 Nov 2026): it and its pages. */
export const AI_TRAINING_PATH = "/ai-training";

const under = (path: string, base: string) => (path === base || path.startsWith(`${base}/`)) && !/\/\.\.?(\/|$)/.test(path);

/** The only pages a meetings-only person may reach (besides the sign-in, sign-out and no-access pages). */
export const isManagerPath = (path: string) =>
  under(path, MANAGER_HOME) || under(path, AI_TRAINING_PATH) || path === PASSWORD_PATH || NOTIFICATION_PATHS.includes(path);

/** Company Brain links. For Hub admins and the Leadership L10 (the same people as the org chart), even when a leader's only role is that meeting. */
export const BRAIN_PATH = "/admin/brain";
export const canManageBrain = (roles: unknown): boolean => Array.isArray(roles) && (roles.includes("hub_admin") || roles.includes("meeting_leadership"));

/** Where to go after signing in. Meetings-only people never land anywhere but /meetings/**. Limited people stay on the pages Pau approved. */
export function afterLoginPath(next: unknown, roles: readonly string[]): string {
  if (roles.length === 0) return "/no-access";
  const target = safeNextPath(next);
  const path = new URL(target, "http://hub.invalid").pathname;
  if (under(path, BRAIN_PATH) && canManageBrain(roles)) return target;
  if (isManagerOnly(roles)) return isManagerPath(path) ? target : MANAGER_HOME;
  if (isLimitedHubUser(roles)) return isLimitedPath(path, roles) ? target : LIMITED_HOME;
  return target;
}

/**
 * The Leadership Assistant's own API: the bubble renders on every page (src/app/layout.tsx), /meetings/** included, so a
 * meetings-only person needs exactly these paths (chat, mic availability and recordings, live dictation). Each route
 * still checks the person itself; this only stops the proxy redirecting the call to a page.
 */
export const ASSISTANT_API_PATHS: readonly string[] = ["/api/assistant", "/api/voice", "/api/voice/stream"];

export type AuthDecision = { action: "next" } | { action: "redirect"; to: string } | { action: "unavailable" } | { action: "not-found" };

/**
 * What the proxy does with a request. `roles` is null while the person is not signed
 * in, an empty list when signed in with no active role, and "error" when the roles
 * could not be read (fail closed, but say it is temporary rather than "no access").
 */
export function authDecision(path: string, search: string, roles: string[] | null | "error"): AuthDecision {
  if (roles === null) {
    if (path === "/logout") return { action: "redirect", to: "/login" };
    if (isOpen(path)) return { action: "next" };
    const back = path === "/" ? "" : `?next=${encodeURIComponent(path + search)}`;
    return { action: "redirect", to: `/login${back}` };
  }
  if (roles === "error") return isOpen(path) ? { action: "next" } : { action: "unavailable" };
  // To anyone else signed in, this page does not exist: a real 404, not a redirect that says it does.
  if (under(path, BRAIN_PATH)) return { action: canManageBrain(roles) ? "next" : "not-found" };
  if (path === "/login") return { action: "redirect", to: roles.length ? (isManagerOnly(roles) ? MANAGER_HOME : "/salon") : "/no-access" };
  if (roles.length === 0 && !isOpen(path)) return { action: "redirect", to: "/no-access" };
  // Meetings-only people reach /meetings/**, the open pages and the assistant's API; everything else goes to /meetings.
  if (isManagerOnly(roles) && !isOpen(path) && !isManagerPath(path) && !ASSISTANT_API_PATHS.includes(path)) return { action: "redirect", to: MANAGER_HOME };
  // Salon-only and Maintenance salon viewers reach only the pages Pau approved; everything else goes to Salon Details.
  if (isLimitedHubUser(roles) && !isOpen(path) && !isLimitedPath(path, roles) && !ASSISTANT_API_PATHS.includes(path)) return { action: "redirect", to: LIMITED_HOME };
  return { action: "next" };
}
