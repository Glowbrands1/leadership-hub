import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { ORG_ROLES } from "@/lib/data/org";
import { canViewOrgChart } from "@/lib/meetings/orgAccess.server";
import { buildOrgTree } from "@/lib/meetings/orgTree";
import { OrgChartTree } from "./OrgChartTree";

export const metadata: Metadata = { title: "Company Org Chart · L10" };

export default function MeetingsOrgChartPage() {
  return (
    <>
      <PageHeader eyebrow="L10 MEETINGS · JB ASSOCIATES" title="Org Chart">
        <Link href="/meetings" className="text-[13px] font-semibold text-bronze hover:underline">
          ← Back to meetings
        </Link>
      </PageHeader>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the org chart…</p>}>
        <Chart />
      </Suspense>
    </>
  );
}

/** Who the person is only exists at request time. The chart is only built for people the database allows. */
async function Chart() {
  await connection();
  if (!(await canViewOrgChart())) {
    return (
      <Card aria-label="Access restricted">
        <h2 className="m-0 text-lg font-bold">Access restricted</h2>
        <p className="m-0 mt-1 text-sm text-muted">The org chart is limited to the leadership team.</p>
      </Card>
    );
  }
  const tree = buildOrgTree(ORG_ROLES);
  if (!tree) return null;
  return <OrgChartTree root={tree} />;
}
