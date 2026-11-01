/**
 * The three apps a person can switch between. One list, used by the sidebar's app switcher.
 *
 * Ask Sunny and Ask Bubbles are separate apps with their own sign-in and data: the switcher only links to them.
 * The addresses default to the production sites and can be overridden per deployment with NEXT_PUBLIC_ASK_SUNNY_URL and
 * NEXT_PUBLIC_ASK_BUBBLES_URL (the same settings the sidebar's Ask Sunny / Ask Bubbles buttons already read).
 */
export const DEFAULT_ASK_SUNNY_URL = "https://ask-sunny.vercel.app";
export const DEFAULT_ASK_BUBBLES_URL = "https://askbubbles.vercel.app";

export interface AppLink {
  id: "hub" | "sunny" | "bubbles";
  label: string;
  href: string;
  /** True for the app you are in. */
  current: boolean;
}

/** Only a normal web address is accepted; anything else (empty, malformed, javascript:, data:) falls back to the default. */
export function safeAppUrl(value: string | undefined, fallback: string): string {
  const v = (value ?? "").trim();
  if (!v) return fallback;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? v : fallback; // v is already trimmed
  } catch {
    return fallback;
  }
}

export function resolveAppLinks(env: { sunny?: string; bubbles?: string }): AppLink[] {
  return [
    { id: "hub", label: "Leadership Hub", href: "/", current: true },
    { id: "sunny", label: "Ask Sunny", href: safeAppUrl(env.sunny, DEFAULT_ASK_SUNNY_URL), current: false },
    { id: "bubbles", label: "Ask Bubbles", href: safeAppUrl(env.bubbles, DEFAULT_ASK_BUBBLES_URL), current: false },
  ];
}

// The settings are read here, literally, so the build can fill them in.
export const APP_LINKS: AppLink[] = resolveAppLinks({
  sunny: process.env.NEXT_PUBLIC_ASK_SUNNY_URL,
  bubbles: process.env.NEXT_PUBLIC_ASK_BUBBLES_URL,
});
