import { createHmac, timingSafeEqual } from "node:crypto";
import { TIMESTAMP_TOLERANCE_SECONDS } from "./limits";

/**
 * Svix / Standard Webhooks signature, checked over the RAW body before anything else is read:
 * HMAC-SHA256 of `${svix-id}.${svix-timestamp}.${body}` with the base64 secret, compared in constant time.
 * Several signatures (v1,<b64> v1,<b64>) and several secrets are accepted so a secret can be rotated. Returns only true/false.
 */
export function verifySvixSignature(
  rawBody: string,
  headers: { get(name: string): string | null },
  secrets: readonly string[],
  nowMs: number,
): boolean {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatureHeader = headers.get("svix-signature");
  if (!id || !timestamp || !signatureHeader || id.length > 256) return false;
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > TIMESTAMP_TOLERANCE_SECONDS) return false;

  const provided: Buffer[] = [];
  for (const part of signatureHeader.split(" ")) {
    const [version, value] = part.split(",");
    if (version === "v1" && value) {
      try { provided.push(Buffer.from(value, "base64")); } catch { /* ignore a malformed entry */ }
    }
  }
  if (provided.length === 0) return false;

  const signedContent = `${id}.${timestamp}.${rawBody}`;
  let ok = false;
  for (const secret of secrets) {
    const body = secret.startsWith("whsec_") ? secret.slice(6) : secret;
    if (!body || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(body)) continue;
    const key = Buffer.from(body, "base64");
    if (key.length === 0) continue;
    const expected = createHmac("sha256", key).update(signedContent).digest();
    for (const candidate of provided) {
      // Compare every candidate (no early exit on a match) so timing does not reveal which one matched.
      if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) ok = true;
    }
  }
  return ok;
}
