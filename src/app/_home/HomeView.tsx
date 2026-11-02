"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AssistantPanel } from "./AssistantPanel";
import { Card, CardTitle, ChipSelect, EmptyState, KpiCard, cardClass, cx, numClass, tableClass, tableHeadClass } from "@/components/ui";
import { MEETING_TIME } from "@/lib/clock";
import { COMPANY_OPTIONS, companyName, filterLocations, salonLink, STATE_OPTIONS, type CompanyFilter, type StateFilter } from "@/lib/data/company-locations";
import { kpiTrend, kpis, locationIdsForRegion, PERIOD_LABELS, summarize, type Period } from "@/lib/data/financials";
import { NEXT_L10_PREVIEW } from "@/lib/data/l10";
import { formatCompactCurrency, formatPercent, parseIsoDate } from "@/lib/format";
import { nextMeetingDate } from "@/lib/status";
import type { RegionFilter } from "@/lib/types";

const PERIOD_OPTIONS = (["week", "mtd", "qtd", "ytd"] as const).map((p) => ({ value: p, label: PERIOD_LABELS[p] }));

const NO_DATA = "—";

export function HomeView() {
  const [period, setPeriod] = useState<Period>("week");
  const [state, setState] = useState<StateFilter>("ALL");
  const [company, setCompany] = useState<CompanyFilter>("ALL");

  // The four key numbers are still the sample figures (no real financial data is connected yet). They follow the region
  // filter where the sample data has that state; South Dakota has none, so they show a dash.
  const sampleIds = useMemo(() => locationIdsForRegion(state as RegionFilter), [state]);
  const k = useMemo(() => kpis(summarize(period, sampleIds)), [period, sampleIds]);
  const hasSample = sampleIds.length > 0;
  // Sparklines: the same sample figures, month by month (hidden where the region has no sample data).
  const trend = useMemo(() => (hasSample ? kpiTrend(sampleIds) : []), [hasSample, sampleIds]);
  const spark = (pick: (t: (typeof trend)[number]) => number) => (trend.length ? trend.map(pick) : undefined);
  const locations = useMemo(() => filterLocations(company, state), [company, state]);

  const meetingDay = parseIsoDate(nextMeetingDate()).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[28px] leading-tight font-bold tracking-tight">Leadership overview</h1>
        <div className="flex flex-wrap gap-2">
          <ChipSelect label="Period" size="sm" value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
          <ChipSelect label="Company" size="sm" value={company} options={COMPANY_OPTIONS} onChange={setCompany} />
          <ChipSelect label="Region" size="sm" value={state} options={STATE_OPTIONS} onChange={setState} />
        </div>
      </header>

      <section aria-label="Key numbers" className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4">
        <KpiCard
          label="Revenue"
          value={hasSample ? formatCompactCurrency(k.revenue) : NO_DATA}
          testId="kpi-revenue"
          note="Sample figures"
          sparkline={spark((t) => t.revenue)}
          sparklineLabel="Revenue, last 6 months"
        />
        <KpiCard
          label="EBITDA"
          value={hasSample ? formatCompactCurrency(k.ebitda) : NO_DATA}
          testId="kpi-ebitda"
          note="Sample figures"
          sparkline={spark((t) => t.ebitda)}
          sparklineLabel="EBITDA, last 6 months"
        />
        <KpiCard
          label="COGS vs target"
          value={hasSample ? formatPercent(k.cogsVsTarget) : NO_DATA}
          testId="kpi-cogs"
          note="Sample figures"
          sparkline={spark((t) => t.cogsVsTarget)}
          sparklineLabel="COGS vs target, last 6 months"
        />
        <KpiCard
          label="Labor %"
          value={hasSample ? formatPercent(k.laborPct) : NO_DATA}
          testId="kpi-labor"
          note="Sample figures"
          sparkline={spark((t) => t.laborPct)}
          sparklineLabel="Labor %, last 6 months"
        />
      </section>

      <section aria-label="Locations" className={cx(cardClass, "overflow-hidden")}>
        <div className="px-5 py-4">
          <CardTitle>Locations</CardTitle>
        </div>
        <div className="overflow-x-auto">
          <table className={cx(tableClass, "min-w-[860px]")} aria-label="Locations">
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col">LOCATION</th>
                <th scope="col">COMPANY</th>
                <th scope="col">STATE</th>
                <th scope="col">HVAC</th>
                <th scope="col">FLOORPLAN</th>
                <th scope="col" className={numClass}>
                  COGS
                </th>
                <th scope="col" className={numClass}>
                  L10 ITEMS
                </th>
              </tr>
            </thead>
            <tbody>
              {locations.map((loc) => (
                <tr key={loc.id}>
                  <td className="font-semibold">
                    {loc.name}
                    {(loc.storeNumber || loc.wovenNumber) && (
                      <span className="ml-2 font-mono text-xs font-normal text-muted tabular-nums">
                        {loc.storeNumber ? `#${loc.storeNumber}` : `Woven ${loc.wovenNumber}`}
                      </span>
                    )}
                  </td>
                  <td>{companyName(loc.company)}</td>
                  <td>{loc.state}</td>
                  <td>
                    {loc.salonCode ? (
                      <Link
                        href={salonLink(loc.salonCode, "hvac")}
                        className="font-semibold text-bronze-deep hover:underline"
                        title="View HVAC records"
                        aria-label={`HVAC records for ${loc.name}`}
                      >
                        View
                      </Link>
                    ) : (
                      <span aria-label="No data" className="text-muted">
                        {NO_DATA}
                      </span>
                    )}
                  </td>
                  <td>
                    {loc.salonCode ? (
                      <Link href={salonLink(loc.salonCode, "plan")} className="font-semibold text-bronze-deep hover:underline" aria-label={`Floorplan for ${loc.name}`}>
                        View
                      </Link>
                    ) : (
                      <span aria-label="No data" className="text-muted">
                        {NO_DATA}
                      </span>
                    )}
                  </td>
                  <td className={cx(numClass, "text-muted")} aria-label="No data">
                    {NO_DATA}
                  </td>
                  <td className={cx(numClass, "text-muted")} aria-label="No data">
                    {NO_DATA}
                  </td>
                </tr>
              ))}
              {locations.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <EmptyState>No locations match these filters.</EmptyState>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-3">
        <Card aria-label="Next L10" hover className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between">
            <CardTitle>
              Next L10 · {meetingDay}, {MEETING_TIME} CT
            </CardTitle>
            <Link href="/l10" className="text-[13px] font-semibold text-bronze-deep hover:underline">
              Open
            </Link>
          </div>
          {NEXT_L10_PREVIEW.map((item) => (
            <div key={item.label} className="flex justify-between border-t border-line/50 py-2.5 text-sm">
              <span>{item.label}</span>
              <span className="font-mono text-muted tabular-nums">{item.minutes}m</span>
            </div>
          ))}
        </Card>
        <AssistantPanel />
      </div>
    </>
  );
}
