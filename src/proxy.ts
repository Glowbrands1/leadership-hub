import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authDecision, hardenCookie, hubAuthEnabled, hubAuthMisconfigured } from "@/lib/hub-auth";

/**
 * Sign-in gate for the Leadership Hub (Next.js 16 "proxy", formerly middleware).
 * Refreshes the Supabase session cookie on every page request, sends signed-out
 * visitors to /login and people with no role to /no-access. Does nothing unless
 * sign-in is configured (see hub-auth.ts). Data access is enforced by the database;
 * this only keeps the interface honest.
 */
export async function proxy(request: NextRequest) {
  if (hubAuthMisconfigured(process.env)) return unavailable("Sign-in is required but not configured for this environment.");
  if (!hubAuthEnabled(process.env)) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.LEADERSHIP_HUB_SUPABASE_URL!, process.env.LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies) => {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, hardenCookie(options, process.env)));
      },
    },
  });

  // getUser() asks Supabase Auth to confirm the session; the cookie alone is not trusted.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  let roles: string[] | null | "error" = null;
  if (user) {
    const { data, error } = await supabase.rpc("hub_my_roles");
    roles = error || !Array.isArray(data) ? "error" : (data as string[]);
  }

  const { pathname, search } = request.nextUrl;
  const decision = authDecision(pathname, search, roles);
  if (decision.action === "unavailable") return unavailable("The Leadership Hub could not check your access just now. Please try again in a minute.");
  // Next's own not-found page, with its 404 status (a page that streams could only answer 200).
  if (decision.action === "not-found") {
    const missing = NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });
    response.cookies.getAll().forEach((c) => missing.cookies.set(c));
    return missing;
  }
  if (decision.action === "redirect") {
    const redirect = NextResponse.redirect(new URL(decision.to, request.url));
    // Keep any refreshed session cookies on the redirect too.
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  return response;
}

function unavailable(message: string) {
  return new NextResponse(`<!doctype html><meta charset="utf-8"><title>Temporarily unavailable</title><p style="font:16px system-ui;margin:3rem auto;max-width:32rem">${message}</p>`, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "30" },
  });
}

export const config = {
  // Pages only: static assets, fonts and the icon are not gated. Exactly /api/salon_parse is the
  // Python function (api/salon_parse.py): it is called with a Bearer token, not the
  // session cookie, and checks the caller's role itself. Exactly /api/reporting/inbound-email is
  // Resend's webhook: it has no session and checks its Svix signature over the raw body first
  // (src/lib/reporting/inbound). Exactly /api/partner/l10 is the partner API: a partner app's server calls it with
  // no Hub session and the route checks its HMAC signature first (src/lib/partner). Exactly /api/ai-training/sync takes AI Training changes published from Ask Sunny and Ask Bubbles: a
  // server call with no session that checks its shared key first (src/lib/ai-training/sync-receive.ts). Exactly /api/ai-training/notify takes "work was
  // submitted" from those apps, checking the shared review key first (src/lib/ai-training/remote.ts). Exactly
  // /api/ai-training/submitters tells those apps' Assignments trackers who submitted here, after the same key. Exactly /api/reporting/bcs-intake takes the
  // nightly BCS report build's workbook: a server call with no session that checks BCS_INTAKE_SECRET first (src/lib/bcs/intake.ts). All are end-anchored with `$`:
  // no sub-path or look-alike is exempt.
  matcher: ["/((?!_next/static|_next/image|icon.svg|favicon.ico|api/salon_parse$|api/reporting/inbound-email$|api/partner/l10$|api/ai-training/sync$|api/ai-training/notify$|api/ai-training/submitters$|api/reporting/bcs-intake$).*)"],
};
