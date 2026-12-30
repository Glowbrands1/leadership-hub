import { receiveSubmittersRequest, reviewKey } from "@/lib/ai-training/remote";
import { loadRosterForApps, loadSubmitters, syncStoreReady } from "@/lib/ai-training/sync-store.server";

/**
 * WHO SUBMITTED AI TRAINING WORK IN THE HUB, for the Assignments trackers in Ask Sunny and Ask Bubbles (Pau, 15 Dec
 * 2026: "make sure this syncs to those who actually submitted ... in all apps ... bubble suny and leadership").
 *
 * Machine to machine: no Hub session, so the sign-in proxy leaves exactly this path alone (src/proxy.ts) and
 * `receiveSubmittersRequest` guards it with the shared review key (AI_TRAINING_REVIEW_KEY). It returns names, review
 * statuses and times, and the tracker's roster, marks and periods (Pau, 28 Dec 2026: one list for all three apps). With the key or the database settings unset it answers 404 as if it did not exist.
 */
export async function POST(request: Request) {
  const result = await receiveSubmittersRequest(request, { key: syncStoreReady() ? reviewKey(process.env) : null, load: (since) => loadSubmitters(since), roster: () => loadRosterForApps() });
  return Response.json(result.body, { status: result.status, headers: { "cache-control": "no-store" } });
}
