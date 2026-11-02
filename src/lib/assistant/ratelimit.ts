/**
 * Simple in-memory sliding-window limiter, keyed per session.
 * Per-instance only (serverless instances do not share it); good enough as a
 * cost guard for this preview. Swap for Upstash if abuse becomes real.
 */
const hits = new Map<string, number[]>();

export function rateLimit(key: string, { windowMs, max }: { windowMs: number; max: number }, now = Date.now()) {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return { ok: false as const, retryAfterSec: Math.ceil((recent[0] + windowMs - now) / 1000) };
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return { ok: true as const };
}

export function resetRateLimit() {
  hits.clear();
}
