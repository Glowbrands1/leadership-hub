import { PageHeader } from "@/components/ui";
import { loadGatedSalonData, unlockProps } from "@/app/salon/_details/SalonDetailsRoute";
import { loadLeaseBook } from "@/lib/leases/book.server";
import { StcLeaseBook } from "./StcLeaseBook";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The STC leases live in the Salon Details dataset (the Lease Portfolio Master import), so this page has the same
 * password gate and the same per-person database checks as Salon Details, and reads per request.
 */
export async function StcLeaseRoute({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  // The BCS leases on Overview come from the BCS Lease Book itself (the version its page shows), so the two never differ.
  const [gated, bcs] = await Promise.all([loadGatedSalonData("STC Lease Book", unlockProps(params, "/leases/stc")), loadLeaseBook()]);
  return (
    <>
      <PageHeader eyebrow="LEASES" title="Sun Tan City Lease Book" />
      <div className="flex flex-col gap-4">{"view" in gated ? gated.view : <StcLeaseBook {...gated} bcsBook={bcs.book} />}</div>
    </>
  );
}
