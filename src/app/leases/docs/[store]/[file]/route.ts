import { readFile } from "node:fs/promises";
import path from "node:path";
import { LEASE_DOCUMENTS } from "@/lib/data/lease-book";
import { hubAuthEnabled } from "@/lib/hub-auth";

/**
 * Serves a BCS lease PDF inline, for the Leases page's preview. Only files listed in LEASE_DOCUMENTS can be served
 * (no path from the URL reaches the disk). The proxy has already required a signed-in person with a hub role; this
 * also refuses outright on any deployment without hub sign-in (a demo or preview), except local development.
 * Two leases (Empire, Kearney) have confidentiality clauses.
 */
const DIR = path.join(process.cwd(), "src/lib/data/lease-docs");

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ store: string; file: string }> },
) {
  if (!hubAuthEnabled(process.env) && process.env.NODE_ENV !== "development")
    return notFound();
  const { store, file } = await params;
  // Own keys only: a store named like an Object property ("constructor", "__proto__") is not a store.
  const docs = Object.hasOwn(LEASE_DOCUMENTS, store) ? LEASE_DOCUMENTS[store] : undefined;
  const doc = Array.isArray(docs) ? docs.find((d) => d.file === file) : undefined;
  if (!doc?.file) return notFound();
  let body: Buffer;
  try {
    body = await readFile(path.join(DIR, store, doc.file));
  } catch {
    return notFound();
  }
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${doc.file}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}

function notFound() {
  return new Response("Not found", {
    status: 404,
    headers: { "Cache-Control": "no-store" },
  });
}
