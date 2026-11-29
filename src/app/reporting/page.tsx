import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { businessDate } from "@/lib/meetings/dueStatus";
import { loadReporting } from "@/lib/reporting/data.server";
import { reportingFixtureMode } from "@/lib/reporting/show";
import type { CompSheet, ReportingTab } from "@/lib/reporting/view-model";
import { ReportingView } from "./ReportingView";

export const metadata: Metadata = { title: "Reporting" };

const TABS: ReportingTab[] = ["comp", "sales", "spa"];
const SHEETS: CompSheet[] = ["mtd", "ytd", "rolling"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

export default function ReportingPage(props: PageProps<"/reporting">) {
  return (
    <Suspense fallback={<PageHeader eyebrow="REPORTING" title="Reporting" />}>
      <ReportingContent searchParams={props.searchParams} />
    </Suspense>
  );
}

/** Who is looking, and whether Reporting is switched on, only exist at request time: never prerendered. */
async function ReportingContent({ searchParams }: { searchParams: PageProps<"/reporting">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const tabParam = one(sp.tab);
  const tab: ReportingTab = TABS.includes(tabParam as ReportingTab) ? (tabParam as ReportingTab) : "comp";
  const dateParam = one(sp.date);
  const sheetParam = one(sp.sheet);
  // No sheet asked for (or an unknown one): null, and the view opens on the first sheet that has data for the date.
  const sheet: CompSheet | null = SHEETS.includes(sheetParam as CompSheet) ? (sheetParam as CompSheet) : null;

  const data = await loadReporting(tab, dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : null);
  // REPORTING_SHOW off (the default): the page does not exist for anyone.
  if (data.state === "off") notFound();
  if (data.state === "no-access") {
    return (
      <>
        <PageHeader eyebrow="REPORTING" title="Reporting" />
        <Card><p className="m-0 text-sm">Reporting is not available for your account yet.</p></Card>
      </>
    );
  }
  if (data.state === "unavailable") {
    return (
      <>
        <PageHeader eyebrow="REPORTING" title="Reporting" />
        <Card><p className="m-0 text-sm">The reporting figures could not be loaded just now. Please try again in a minute.</p></Card>
      </>
    );
  }
  // Today is the Central business day, as on Home: the UTC date is already tomorrow from 6 PM CST.
  return (
    <ReportingView
      tab={tab} sheet={sheet} stem={one(sp.stem)} company={one(sp.company)}
      status={data.status} dates={data.dates} asOf={data.asOf} rows={data.rows} rejections={data.rejections} receivedAt={data.receivedAt}
      todayIso={businessDate()} synthetic={reportingFixtureMode(process.env)}
    />
  );
}
