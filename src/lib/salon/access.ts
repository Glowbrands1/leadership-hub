/**
 * Phase A has no sign-in yet, so real salon data is never served on Production.
 * Preview deployments sit behind Vercel Authentication; local runs are private.
 * Replace this with the signed-in user's role check when authentication lands.
 */
export function salonDataBlockedReason(env: Record<string, string | undefined>): string | null {
  if (env.VERCEL_ENV === "production") {
    return "Salon data is not served on Production until sign-in and access control are in place.";
  }
  return null;
}
