"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AssistantPanel } from "./AssistantPanel";
import { Card, CardTitle, ChipSelect, EmptyState, KpiCard, cardClass, cx, numClass, tableClass, tableHeadClass } from "@/components/ui";
import { MEETING_TIME } from "@/lib/clock";
import { COMPANY_OPTIONS, companyName, filterLocations, salonLink, STATE_OPTIONS, type CompanyFilter, type StateFilter } from "@/lib/data/company-locations";
import { kpiTrend, kpis, locationIdsForRegion, PERIOD_LABELS, summarize, type Period } from "@/lib/data/financials";
import { NEXT_L10_PREVIEW } from "@/lib/data/l10";
import { formatCompactCurrency, formatLongDate, formatPercent, parseIsoDate } from "@/lib/format";
import { STALE_AFTER_DAYS, daysOld, formatValue, type HomeReporting } from "@/lib/reporting/view-model";
import { nextMeetingDate } from "@/lib/status";
import type { RegionFilter } from "@/lib/types";

const PERIOD_OPTIONS = (["week", "mtd", "qtd", "ytd"] as const).map((p) => ({ value: p, label: PERIOD_LABELS[p] }));

const NO_DATA = "—";

/** `reporting` is null unless Reporting is switched on, the person may read it, and a Sales Totals report has arrived: then Home is exactly as it always was. */
export function HomeView({ reporting = null, todayIso = null }: { reporting?: HomeReporting | null; todayIso?: string | null }) {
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

  // Real figures: only for the locations the report placed. A sum is shown only with how many locations it covers, never as a company total.
  const real = reporting ? locations.filter((l) => reporting.byLocation[l.id]) : [];
  const realRevenue = reporting ? real.reduce((sum, l) => sum + (reporting.byLocation[l.id].revenue ?? 0), 0) : 0;
  const realTans = reporting ? real.reduce((sum, l) => sum + (reporting.byLocation[l.id].tans ?? 0), 0) : 0;
  const realNote = reporting ? `MTD · ${real.length} of ${locations.length} locations` : "";
  const age = reporting && todayIso ? daysOld(reporting.asOf, todayIso) : null;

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

      {reporting && (
        <p className={cx(cardClass, "m-0 flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm")} data-testid="reporting-asof">
          <span><strong>Real figures from the Sales Totals report, as of {formatLongDate(reporting.asOf)}.</strong> Revenue and Tans below, and the two month-to-date columns, are real; the other numbers are not.</span>
          {age !== null && age > STALE_AFTER_DAYS.sales && <span className="font-semibold text-warn-ink" data-testid="reporting-stale">May be out of date: {age} days old</span>}
          {reporting.synthetic && <span className="font-semibold" data-testid="reporting-synthetic">Synthetic example data: not real figures.</span>}
        </p>
      )}

      <section aria-label="Key numbers" className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4">
        {reporting ? (
          <>
            <KpiCard label="Revenue" value={real.length ? formatValue(realRevenue, "currency").replace(/\.\d\d$/, "") : NO_DATA} testId="kpi-revenue-real" note={realNote} />
            <KpiCard label="Tans" value={real.length ? formatValue(realTans, "count") : NO_DATA} testId="kpi-tans-real" note={realNote} />
          </>
        ) : (
          <KpiCard
            label="Revenue"
            value={hasSample ? formatCompactCurrency(k.revenue) : NO_DATA}
            testId="kpi-revenue"
            note="Sample figures"
            sparkline={spark((t) => t.revenue)}
            sparklineLabel="Revenue, last 6 months"
          />
        )}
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
          <table className={cx(tableClass, reporting ? "min-w-[1080px]" : "min-w-[860px]")} aria-label="Locations">
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col">LOCATION</th>
                <th scope="col">COMPANY</th>
                <th scope="col">STATE</th>
                <th scope="col">HVAC</th>
                <th scope="col">FLOORPLAN</th>
                {reporting && (
                  <th scope="col" className={numClass}>
                    MTD REVENUE
                  </th>
                )}
                {reporting && (
                  <th scope="col" className={numClass}>
                    MTD TANS
                  </th>
                )}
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
                  {reporting && (
                    <td className={numClass} aria-label={reporting.byLocation[loc.id] ? undefined : "No data"}>
                      {reporting.byLocation[loc.id]?.revenue != null ? formatValue(reporting.byLocation[loc.id].revenue, "currency").replace(/\.\d\d$/, "") : NO_DATA}
                    </td>
                  )}
                  {reporting && (
                    <td className={numClass} aria-label={reporting.byLocation[loc.id] ? undefined : "No data"}>
                      {reporting.byLocation[loc.id]?.tans != null ? formatValue(reporting.byLocation[loc.id].tans, "count") : NO_DATA}
                    </td>
                  )}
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
                  <td colSpan={reporting ? 9 : 7}>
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
