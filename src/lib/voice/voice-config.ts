import "server-only";

type Env = Record<string, string | undefined>;

/**
 * The voice switch. Off unless VOICE_INPUT_ENABLED is on/true/1/yes, read on the server the way the Salon Details
 * switch is (src/lib/salon/feature-flag.ts).
 */
export function voiceSwitchOn(env: Env = process.env): boolean {
  return /^(1|on|true|yes)$/i.test((env.VOICE_INPUT_ENABLED ?? "").trim());
}

/** The pilot list: VOICE_INPUT_USERS, comma-separated sign-in emails, trimmed and compared without letter case. */
function pilotList(env: Env): Set<string> {
  return new Set(
    (env.VOICE_INPUT_USERS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Whether the mic is on for this person. `email` must come from Supabase auth.getUser() on the server, never from the
 * browser. False when the switch is off, the speech key is missing, the person has no active role, or their email is not
 * on VOICE_INPUT_USERS (an empty or missing list means nobody; a single "*" means everyone with an active role, the
 * owner, 27 Nov 2026: "roll out the mic to all pls, all users + all apps"). The list itself never leaves this function.
 */
export function voiceInputEnabledFor({ email, hasActiveRole }: { email: string | null | undefined; hasActiveRole: boolean }, env: Env = process.env): boolean {
  if (!voiceSwitchOn(env)) return false;
  if (!(env.ASSEMBLYAI_API_KEY ?? "").trim()) return false;
  if (!hasActiveRole) return false;
  const who = (email ?? "").trim().toLowerCase();
  if (!who) return false;
  const list = pilotList(env);
  return list.has("*") || list.has(who);
}
