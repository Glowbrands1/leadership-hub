import { handleInboundEmail } from "@/lib/reporting/inbound/handler";
import { createPgIngest } from "@/lib/reporting/inbound/ingest-client";
import { notifyOps } from "@/lib/ops/alerts";

// Resend's `email.received` webhook. Reachable without a session (see the reviewed exemption in src/proxy.ts);
// protected by its Svix signature, checked first. No `export const dynamic`: Cache Components removed it, and a POST
// handler that reads the request is dynamic by nature. `runtime` is not allowed either under Cache Components (the default is Node).
export const maxDuration = 60;

export async function POST(request: Request) {
  return handleInboundEmail(request, { env: process.env, now: Date.now, createIngest: createPgIngest, alert: (event) => notifyOps(event) });
}
