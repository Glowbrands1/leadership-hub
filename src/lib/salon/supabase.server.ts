import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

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
 * Sign-in, sign-out and session refresh belong to the Leadership Hub Login Center;
 * this page only reads the session, so cookies are never written here (Server
 * Components cannot set them).
 */
export async function createRequestClient(config: { url: string; key: string }) {
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: () => {},
    },
  });
}
