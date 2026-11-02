/**
 * Guards the private-file data source, which has no sign-in: its data is never
 * served on Production. The database source (SALON_DATA_SOURCE=supabase) needs no
 * such guard because the database itself checks the signed-in person's role.
 */
export function salonDataBlockedReason(env: Record<string, string | undefined>): string | null {
  if (env.VERCEL_ENV === "production") {
    return "Salon data is not served on Production until sign-in and access control are in place.";
  }
  return null;
}
