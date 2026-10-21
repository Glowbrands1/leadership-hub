import type { Metadata } from "next";
import { LeasesView } from "./LeasesView";

export const metadata: Metadata = { title: "Leases" };

export default function LeasesPage() {
  return <LeasesView />;
}
