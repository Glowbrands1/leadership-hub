import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/ui";
import { OrgChartGate } from "../meetings/org-chart/OrgChartGate";

export const metadata: Metadata = { title: "Org Chart" };

/** The same Org Chart as the one inside Meetings (Leadership Team plus company tree), so the two never differ. */
export default function OrgChartPage() {
  return (
    <>
      <PageHeader eyebrow="OPERATIONS · JB ASSOCIATES" title="Org Chart" />
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the org chart…</p>}>
        <OrgChartGate />
      </Suspense>
    </>
  );
}
