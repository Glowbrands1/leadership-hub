import { listPending } from "@/lib/brain/client.server";
import { viewerBrainAccess } from "@/lib/brain/data.server";

/** The sidebar badge's number, straight from the brain. 404 to anyone who may not approve, like the page. */
export async function GET(): Promise<Response> {
  if (!(await viewerBrainAccess()).approve) return new Response(null, { status: 404 });
  const pending = await listPending();
  return Response.json({ count: pending.ok ? pending.items.length : null }, { headers: { "cache-control": "no-store" } });
}
