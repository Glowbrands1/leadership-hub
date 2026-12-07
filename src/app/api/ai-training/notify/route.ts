import { receiveRemoteNotify, reviewKey } from "@/lib/ai-training/remote";
import { storeRemoteNotify, syncStoreReady } from "@/lib/ai-training/sync-store.server";

/**
 * "WORK WAS SUBMITTED IN ASK SUNNY / ASK BUBBLES": rings AI Training reviewers' bells in the Hub (Madeline, 7 Dec 2026:
 * "when AI submissions happen on bubbles or sunny, its not showing on my leadership hub").
 *
 * Machine to machine: no Hub session, so the sign-in proxy leaves exactly this path alone (src/proxy.ts) and
 * `receiveRemoteNotify` guards it with the shared review key (AI_TRAINING_REVIEW_KEY, the same value in all three apps).
 * It can only add a bell note; the submission itself is read from its app when a reviewer opens Manage training. With
 * the key or the database settings unset it answers 404 as if it did not exist.
 */
export async function POST(request: Request) {
  const result = await receiveRemoteNotify(request, { key: syncStoreReady() ? reviewKey(process.env) : null, store: (input) => storeRemoteNotify(input) });
  return Response.json(result.body, { status: result.status, headers: { "cache-control": "no-store" } });
}
