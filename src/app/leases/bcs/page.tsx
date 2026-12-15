import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { loadLeaseBook } from "@/lib/leases/book.server";
import { LeasesView } from "../LeasesView";

export const metadata: Metadata = { title: "BCS Lease Book" };

// Reading a lease document with AI (Lease documents → upload) can take a minute or two for a long scan.
export const maxDuration = 300;

/**
 * The BCS Lease Book is read per request as the signed-in person: the latest approved version in the database.
 * ?store=<key> (Home's Leases column) opens that store's file.
 */
async function LeasesRoute({ searchParams }: { searchParams: PageProps<"/leases/bcs">["searchParams"] }) {
  await connection();
  const [{ book }, params] = await Promise.all([loadLeaseBook(), searchParams]);
  const store = typeof params.store === "string" && book.stores[params.store] ? params.store : undefined;
  return <LeasesView book={book} initialStore={store} />;
}

export default function BcsLeaseBookPage({ searchParams }: PageProps<"/leases/bcs">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading leases…</p>}>
      <LeasesRoute searchParams={searchParams} />
    </Suspense>
  );
}
