import { PageHeader } from "@/components/ui";
import { loadGatedSalonData, unlockProps } from "@/app/salon/_details/SalonDetailsRoute";
import { StcLeaseBook } from "./StcLeaseBook";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The STC leases live in the Salon Details dataset (the Lease Portfolio Master import), so this page has the same
 * password gate and the same per-person database checks as Salon Details, and reads per request.
 */
export async function StcLeaseRoute({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const gated = await loadGatedSalonData("STC Lease Book", unlockProps(params, "/leases/stc"));
  return (
    <>
      <PageHeader eyebrow="LEASES" title="Sun Tan City Lease Book" />
      <div className="flex flex-col gap-4">{"view" in gated ? gated.view : <StcLeaseBook {...gated} />}</div>
    </>
  );
}
