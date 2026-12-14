import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { loadLeaseBook } from "@/lib/leases/book.server";
import { LeasesView } from "../LeasesView";

export const metadata: Metadata = { title: "BCS Lease Book" };

// Reading a lease document with AI (Lease documents → upload) can take a minute or two for a long scan.
export const maxDuration = 300;

/** The BCS Lease Book is read per request as the signed-in person: the latest approved version in the database. */
async function LeasesRoute() {
  await connection();
  const { book } = await loadLeaseBook();
  return <LeasesView book={book} />;
}

export default function BcsLeaseBookPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading leases…</p>}>
      <LeasesRoute />
    </Suspense>
  );
}
