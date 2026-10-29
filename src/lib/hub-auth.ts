/**
 * Sign-in rules for the Leadership Hub. Pure functions, so the request proxy, the
 * login action and the tests all use the same decisions.
 *
 * Sign-in is on when the Hub reads Salon Details from Supabase
 * (SALON_DATA_SOURCE=supabase) and the Hub-specific Supabase settings exist. Every
 * other mode (sample, encrypted, private file) keeps working without an account.
 * The database, not this file, decides who may read or change data.
 */
type Env = Record<string, string | undefined>;

export function hubAuthEnabled(env: Env): boolean {
  return env.SALON_DATA_SOURCE === "supabase" && !!env.LEADERSHIP_HUB_SUPABASE_URL && !!env.LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY;
}

/** Where to go after signing in: only a path on this site, never another address. */
export function safeNextPath(next: unknown): string {
  const value = typeof next === "string" ? next : "";
  return /^\/(?!\/)[\w\-./?=&%+#]*$/.test(value) && !value.startsWith("/login") ? value : "/salon";
}

const OPEN_PATHS = ["/login", "/logout", "/no-access"];
const isOpen = (path: string) => OPEN_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

export type AuthDecision = { action: "next" } | { action: "redirect"; to: string };

/**
 * What the proxy does with a request. `roles` is null while the person is not signed
 * in; an empty list means signed in but with no active role.
 */
export function authDecision(path: string, search: string, roles: string[] | null): AuthDecision {
  if (roles === null) {
    if (isOpen(path) && path !== "/logout") return { action: "next" };
    const back = path === "/" ? "" : `?next=${encodeURIComponent(path + search)}`;
    return { action: "redirect", to: `/login${back}` };
  }
  if (path === "/login") return { action: "redirect", to: roles.length ? "/salon" : "/no-access" };
  if (roles.length === 0 && !isOpen(path)) return { action: "redirect", to: "/no-access" };
  return { action: "next" };
}
