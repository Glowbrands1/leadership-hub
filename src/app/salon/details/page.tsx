import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isSalonV2Enabled } from "@/lib/salon/feature-flag";
import { SalonDetailsRoute } from "../_details/SalonDetailsRoute";

export const metadata: Metadata = { title: "Salon Details" };

/**
 * The migrated Salon Details interface. With SALON_V2 on, next.config.ts rewrites
 * /salon here so existing links keep working; with it off this route does not
 * exist and /salon is the original page, untouched.
 */
export default function SalonDetailsPage({ searchParams }: PageProps<"/salon/details">) {
  if (!isSalonV2Enabled()) notFound();
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading salon details…</p>}>
      <SalonDetailsRoute searchParams={searchParams} />
    </Suspense>
  );
}
