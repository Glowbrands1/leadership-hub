import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/ui";
import { OrgChartGate } from "./OrgChartGate";
import Link from "next/link";

export const metadata: Metadata = { title: "Company Org Chart · L10" };

export default function MeetingsOrgChartPage() {
  return (
    <>
      <PageHeader eyebrow="L10 MEETINGS · JB ASSOCIATES" title="Org Chart">
        <Link href="/meetings" className="text-[13px] font-semibold text-bronze-deep hover:underline">
          ← Back to meetings
        </Link>
      </PageHeader>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the org chart…</p>}>
        <OrgChartGate />
      </Suspense>
    </>
  );
}
