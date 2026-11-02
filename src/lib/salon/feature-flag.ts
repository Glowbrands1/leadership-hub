/**
 * The new Salon Details interface is off unless SALON_V2 is set to on/true/1/yes.
 * It is read when /salon is rendered on the server, which happens at build time
 * while the flag is off, so changing it needs a rebuild (a Vercel redeploy).
 */
export function isSalonV2Enabled(env: Record<string, string | undefined> = process.env): boolean {
  return /^(1|on|true|yes)$/i.test((env.SALON_V2 ?? "").trim());
}
