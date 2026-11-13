import { rateLimit } from "@/lib/assistant/ratelimit";
import { handlePartnerOp } from "@/lib/partner/ops";
import { partnerConfig, partnerFilesClient, partnerRpc } from "@/lib/partner/service.server";
import { PARTNER_HEADERS, PARTNER_ID, verifyPartnerRequest } from "@/lib/partner/signature";

/**
 * The partner API: a partner app's server (Ask Sunny) opens an allowlisted L10 meeting for one of its signed-in people.
 *
 *  - Not behind the Hub's sign-in proxy (no Hub session exists); the proxy exempts exactly this path and this handler
 *    checks the request's signature before anything else.
 *  - Each partner signs with its OWN secret (HUB_PARTNER_SECRET_<PARTNER ID>); the database allowlist is per partner.
 *  - Fails closed: without that partner's secret, the service key or the database URL every request is a 404, and so
 *    is any request whose signature, timestamp or nonce is wrong. A nonce is claimed in the database, so a captured
 *    request cannot be replayed on any server instance.
 *  - The database decides access (l10_partner_* functions): only that partner's allowlisted meetings, only for a
 *    person whose Hub account can sign in and holds the meeting's role. This handler never widens that.
 */
const MAX_BODY = 1_200_000; // a 1 MB meeting document plus its envelope
const LIMIT = { windowMs: 60_000, max: 240 }; // per person: polling every 4 s plus saves, the bell and the assistant

const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  const partnerId = req.headers.get(PARTNER_HEADERS.partner) ?? "";
  if (!PARTNER_ID.test(partnerId)) return notFound();
  const config = partnerConfig(process.env, partnerId);
  if (!config) return notFound();

  const body = await req.text();
  if (body.length > MAX_BODY) return Response.json({ error: "too_large" }, { status: 413 });
  const now = Date.now();
  const ok = verifyPartnerRequest({
    secret: config.secret,
    partnerId,
    timestamp: req.headers.get(PARTNER_HEADERS.timestamp),
    signature: req.headers.get(PARTNER_HEADERS.signature),
    body,
    now,
  });
  if (!ok) return notFound();

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  const envelope = parsed as { nonce?: unknown; email?: unknown };
  if (typeof envelope.nonce !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(envelope.nonce)) return notFound();
  if (typeof envelope.email === "string") {
    const limit = rateLimit(`partner:${partnerId}:${envelope.email.trim().toLowerCase()}`, LIMIT, now);
    if (!limit.ok) return Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } });
  }

  try {
    const rpc = partnerRpc(config);
    // One use per nonce, across every instance (l10.partner_nonces). A replay, or a database that cannot say, is a 404.
    const claim = await rpc("l10_partner_claim_nonce", { p_partner: partnerId, p_nonce: envelope.nonce });
    if (claim.error || claim.data !== true) return notFound();
    const result = await handlePartnerOp(parsed, { rpc, partnerId, assistantModel: process.env.ASSISTANT_MODEL, files: (meetingKey, uploadedBy) => partnerFilesClient(config, meetingKey, uploadedBy) });
    return Response.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    // Never echo the request (it holds the person's email and meeting content).
    console.error("[partner] operation failed");
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
