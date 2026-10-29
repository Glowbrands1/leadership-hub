import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { hardenCookie } from "@/lib/hub-auth";

/**
 * The Leadership Hub project's URL and publishable key. The key is public by design
 * (Row Level Security protects the data); the Hub-specific names keep this page from
 * ever picking up another app's generic NEXT_PUBLIC_SUPABASE_* settings.
 */
export function supabaseConfig(env: Record<string, string | undefined>) {
  const url = env.LEADERSHIP_HUB_SUPABASE_URL;
  const key = env.LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

/**
 * A Supabase client acting as the person whose session cookie came with the request.
 * Sign-in and sign-out (Server Actions and route handlers) write the session cookie
 * through it. Session refresh happens in src/proxy.ts; a Server Component cannot set
 * cookies, so a write attempted from one is ignored rather than failing the render.
 */
export async function createRequestClient(config: { url: string; key: string }) {
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (cookies) => {
        try {
          cookies.forEach(({ name, value, options }) => store.set(name, value, hardenCookie(options, process.env)));
        } catch {
          // Called from a Server Component: the proxy has already refreshed the session.
        }
      },
    },
  });
}
