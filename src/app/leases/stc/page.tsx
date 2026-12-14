import type { Metadata } from "next";
import { Suspense } from "react";
import { StcLeaseRoute } from "./StcLeaseRoute";

export const metadata: Metadata = { title: "STC Lease Book" };

/** The Sun Tan City Lease Book: the STC leases, moved here from Salon Details (Dec 2026). */
export default function StcLeaseBookPage({ searchParams }: PageProps<"/leases/stc">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading leases…</p>}>
      <StcLeaseRoute searchParams={searchParams} />
    </Suspense>
  );
}
