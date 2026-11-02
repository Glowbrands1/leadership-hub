/** Rules for a new password. Pure, so the form, the server action and the tests agree. */
export const MIN_PASSWORD = 12;
/** Supabase hashes with bcrypt, which only reads the first 72 bytes. */
export const MAX_PASSWORD_BYTES = 72;

export type PasswordProblem = "missing" | "mismatch" | "short" | "long" | "same";

export const PASSWORD_MESSAGES: Record<PasswordProblem, string> = {
  missing: "Enter your current password and a new one.",
  mismatch: "The two new passwords do not match.",
  short: `Use at least ${MIN_PASSWORD} characters.`,
  long: `Use at most ${MAX_PASSWORD_BYTES} characters.`,
  same: "Choose a password that is different from your current one.",
};

export function checkNewPassword(current: string, next: string, confirm: string): PasswordProblem | null {
  if (!current || !next || !confirm) return "missing";
  if (next !== confirm) return "mismatch";
  if ([...next].length < MIN_PASSWORD) return "short";
  if (new TextEncoder().encode(next).length > MAX_PASSWORD_BYTES) return "long";
  if (next === current) return "same";
  return null;
}

/**
 * Wrong-guess limiter per person: `max` failures inside `windowMs` lock further tries until the oldest ages out.
 * Kept in memory (per server instance), on top of Supabase's own sign-in limits.
 */
export function createAttemptLimiter(max = 5, windowMs = 15 * 60 * 1000) {
  const failures = new Map<string, number[]>();
  const recent = (id: string, now: number) => (failures.get(id) ?? []).filter((t) => now - t < windowMs);
  return {
    locked(id: string, now: number): boolean {
      const r = recent(id, now);
      if (r.length) failures.set(id, r);
      else failures.delete(id);
      return r.length >= max;
    },
    fail(id: string, now: number): void {
      failures.set(id, [...recent(id, now), now]);
    },
    clear(id: string): void {
      failures.delete(id);
    },
  };
}
