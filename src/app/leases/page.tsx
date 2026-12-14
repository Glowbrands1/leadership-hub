import { redirect } from "next/navigation";

/** Leases holds two books, BCS and Sun Tan City; the bare /leases address (older links, the sidebar's "Leases") opens the BCS one. */
export default function LeasesPage() {
  redirect("/leases/bcs");
}
