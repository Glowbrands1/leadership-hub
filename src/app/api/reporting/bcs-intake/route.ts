import { bcsIntakeConfig, bcsIntakeStatus, receiveBcsIntake, type BcsIntakeResult } from "@/lib/bcs/intake";
import { bcsIntakeStoreReady, storeBcsIntake } from "@/lib/bcs/intake-store.server";

/**
 * THE NIGHTLY BCS REPORT BUILD UPLOADS BCS_Finished_Report_YYYY-MM-DD.xlsx HERE (docs/bcs-intake.md).
 *
 * Machine to machine: no Hub session, so the sign-in proxy leaves exactly this path alone (src/proxy.ts) and
 * `receiveBcsIntake` guards it: the intake key (BCS_INTAKE_SECRET), then the same checks and parser as a hub admin's
 * Import on Financials, then one database function as the service role. With the key or the database settings unset it
 * answers 404 as if it did not exist.
 */

function reply(result: BcsIntakeResult) {
  const headers: Record<string, string> = { "cache-control": "no-store" };
  if (result.retryAfterSec) headers["retry-after"] = String(result.retryAfterSec);
  return Response.json(result.body, { status: result.status, headers });
}

export async function POST(request: Request) {
  return reply(await receiveBcsIntake(request, { config: bcsIntakeConfig(process.env, bcsIntakeStoreReady()), store: (input) => storeBcsIntake(input) }));
}

export async function GET(request: Request) {
  return reply(await bcsIntakeStatus(request, process.env, bcsIntakeStoreReady()));
}
