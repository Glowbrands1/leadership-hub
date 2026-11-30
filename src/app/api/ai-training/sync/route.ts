import { receiveSync, syncReceiveConfig } from "@/lib/ai-training/sync-receive";
import { storeSync, syncStoreReady } from "@/lib/ai-training/sync-store.server";

/**
 * AI TRAINING CHANGES PUBLISHED FROM ASK SUNNY OR ASK BUBBLES ("Also publish to Leadership Hub").
 *
 * Machine to machine: no Hub session, so the sign-in proxy leaves exactly this path alone (src/proxy.ts) and
 * `receiveSync` guards it: the shared key (AI_TRAINING_SYNC_KEY, the same value as AI_TRAINING_HUB_SYNC_KEY in Ask
 * Sunny and Ask Bubbles), validation, then the database's own editor check. With the key or the database settings
 * unset it answers 404 as if it did not exist.
 */

export async function POST(request: Request) {
  const result = await receiveSync(request, { config: syncReceiveConfig(process.env, syncStoreReady()), store: (email, bundle) => storeSync(email, bundle) });
  return Response.json(result.body, { status: result.status, headers: { "cache-control": "no-store" } });
}
