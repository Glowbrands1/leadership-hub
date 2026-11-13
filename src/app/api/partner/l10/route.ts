import { rateLimit } from "@/lib/assistant/ratelimit";
import { handlePartnerOp } from "@/lib/partner/ops";
import { partnerConfig, partnerRpc } from "@/lib/partner/service.server";
import { PARTNER_HEADERS, verifyPartnerRequest } from "@/lib/partner/signature";

/**
 * The partner API: a partner app's server (Ask Sunny) opens an allowlisted L10 meeting for one of its signed-in people.
 *
 *  - Not behind the Hub's sign-in proxy (no Hub session exists); the proxy exempts exactly this path and this handler
 *    checks the request's signature before anything else.
 *  - Fails closed: without the shared secret, the service key or the database URL every request is a 404, and so is
 *    any request whose signature, timestamp or nonce is wrong.
 *  - The database decides access (l10_partner_* functions): only the meetings on its allowlist, only for a person
 *    whose Hub account holds the meeting's role. This handler never widens that.
 */
const MAX_BODY = 1_200_000; // a 1 MB meeting document plus its envelope
const LIMIT = { windowMs: 60_000, max: 240 }; // per person: polling every 4 s plus saves, the bell and the assistant

/** Nonces seen in the last few minutes on this instance: a captured request cannot be replayed here. */
const seen = new Map<string, number>();
function firstUse(nonce: string, now: number): boolean {
  if (seen.size > 20_000) for (const [n, t] of seen) if (now - t > 10 * 60_000) seen.delete(n);
  if (seen.has(nonce)) return false;
  seen.set(nonce, now);
  return true;
}

const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const config = partnerConfig(process.env);
  if (!config) return notFound();

  const body = await req.text();
  if (body.length > MAX_BODY) return Response.json({ error: "too_large" }, { status: 413 });
  const now = Date.now();
  const partnerId = req.headers.get(PARTNER_HEADERS.partner);
  const ok = verifyPartnerRequest({
    secret: config.secret,
    partnerId,
    timestamp: req.headers.get(PARTNER_HEADERS.timestamp),
    signature: req.headers.get(PARTNER_HEADERS.signature),
    body,
    now,
  });
  if (!ok || !partnerId) return notFound();

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  const envelope = parsed as { nonce?: unknown; email?: unknown };
  if (typeof envelope.nonce !== "string" || !firstUse(envelope.nonce, now)) return notFound();
  if (typeof envelope.email === "string") {
    const limit = rateLimit(`partner:${partnerId}:${envelope.email.trim().toLowerCase()}`, LIMIT, now);
    if (!limit.ok) return Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } });
  }

  try {
    const result = await handlePartnerOp(parsed, { rpc: partnerRpc(config), partnerId, assistantModel: process.env.ASSISTANT_MODEL });
    return Response.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    // Never echo the request (it holds the person's email and meeting content).
    console.error("[partner] operation failed");
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
