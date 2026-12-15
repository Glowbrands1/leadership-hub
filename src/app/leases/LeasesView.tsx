"use client";

import { PageHeader } from "@/components/ui";
import type { LeaseBookData } from "@/lib/data/lease-book";
import { LeaseBook } from "./LeaseBook";

/** The Leases page is the BCS Lease Book. (The mock "Lease portfolio" tab was removed, Dec 10.) */
export function LeasesView({ book, initialStore }: { book?: LeaseBookData; initialStore?: string } = {}) {
  return (
    <>
      <PageHeader eyebrow="LEASES" title="BCS Lease Book" />
      <div className="flex flex-col gap-4">
        <LeaseBook book={book} initialStore={initialStore} />
      </div>
    </>
  );
}
