"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AssistantPanel } from "./AssistantPanel";
import { Card, CardTitle, ChipSelect, KpiCard, cardClass, cx, tableHeadClass } from "@/components/ui";
import { MEETING_TIME } from "@/lib/clock";
import { COMPANY_OPTIONS, companyName, filterLocations, salonLink, STATE_OPTIONS, type CompanyFilter, type StateFilter } from "@/lib/data/company-locations";
import { kpis, locationIdsForRegion, PERIOD_LABELS, summarize, type Period } from "@/lib/data/financials";
import { NEXT_L10_PREVIEW } from "@/lib/data/l10";
import { formatCompactCurrency, formatLongDate, formatPercent, parseIsoDate } from "@/lib/format";
import { STALE_AFTER_DAYS, daysOld, formatValue, type HomeReporting } from "@/lib/reporting/view-model";
import { nextMeetingDate } from "@/lib/status";
import type { RegionFilter } from "@/lib/types";

const PERIOD_OPTIONS = (["week", "mtd", "qtd", "ytd"] as const).map((p) => ({ value: p, label: PERIOD_LABELS[p] }));

const COLS = "grid grid-cols-[2fr_1.2fr_0.7fr_0.9fr_0.9fr_0.7fr_0.8fr] gap-3";
// With real Sales Totals figures two columns are added (month-to-date revenue and tans); everything else is unchanged.
const COLS_REAL = "grid grid-cols-[2fr_1.2fr_0.7fr_0.9fr_0.9fr_1.1fr_0.8fr_0.7fr_0.8fr] gap-3";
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
  const locations = useMemo(() => filterLocations(company, state), [company, state]);

  // Real figures: only for the locations the report placed. A sum is shown only with how many locations it covers, never as a company total.
  const real = reporting ? locations.filter((l) => reporting.byLocation[l.id]) : [];
  const realRevenue = reporting ? real.reduce((sum, l) => sum + (reporting.byLocation[l.id].revenue ?? 0), 0) : 0;
  const realTans = reporting ? real.reduce((sum, l) => sum + (reporting.byLocation[l.id].tans ?? 0), 0) : 0;
  const realNote = reporting ? `MTD · ${real.length} of ${locations.length} locations` : "";
  const age = reporting && todayIso ? daysOld(reporting.asOf, todayIso) : null;
  const cols = reporting ? COLS_REAL : COLS;

  const meetingDay = parseIsoDate(nextMeetingDate()).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[26px] font-bold">Leadership overview</h1>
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

      <section aria-label="Key numbers" className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
        {reporting ? (
          <>
            <KpiCard label="Revenue" value={real.length ? formatValue(realRevenue, "currency").replace(/\.\d\d$/, "") : NO_DATA} testId="kpi-revenue-real" note={realNote} />
            <KpiCard label="Tans" value={real.length ? formatValue(realTans, "count") : NO_DATA} testId="kpi-tans-real" note={realNote} />
          </>
        ) : (
          <KpiCard label="Revenue" value={hasSample ? formatCompactCurrency(k.revenue) : NO_DATA} testId="kpi-revenue" note="Sample figures" />
        )}
        <KpiCard label="EBITDA" value={hasSample ? formatCompactCurrency(k.ebitda) : NO_DATA} testId="kpi-ebitda" note="Sample figures" />
        <KpiCard label="COGS vs target" value={hasSample ? formatPercent(k.cogsVsTarget) : NO_DATA} testId="kpi-cogs" note="Sample figures" />
        <KpiCard label="Labor %" value={hasSample ? formatPercent(k.laborPct) : NO_DATA} testId="kpi-labor" note="Sample figures" />
      </section>

      <section aria-label="Locations" className={cx(cardClass, "overflow-x-auto")}>
        <div className={reporting ? "min-w-[1080px]" : "min-w-[860px]"} role="table" aria-label="Locations">
          <div role="row" className={cx(cols, tableHeadClass, "rounded-t-[9px] px-[18px] py-3")}>
            <span role="columnheader">LOCATION</span>
            <span role="columnheader">COMPANY</span>
            <span role="columnheader">STATE</span>
            <span role="columnheader">HVAC</span>
            <span role="columnheader">FLOORPLAN</span>
            {reporting && <span role="columnheader">MTD REVENUE</span>}
            {reporting && <span role="columnheader">MTD TANS</span>}
            <span role="columnheader">COGS</span>
            <span role="columnheader">L10 ITEMS</span>
          </div>
          {locations.map((loc) => (
            <div role="row" key={loc.id} className={cx(cols, "items-center border-t border-rule px-[18px] py-3.5 text-sm")}>
              <span role="cell" className="font-semibold">
                {loc.name}
                {(loc.storeNumber || loc.wovenNumber) && <span className="ml-2 font-mono text-xs font-normal text-muted">{loc.storeNumber ? `#${loc.storeNumber}` : `Woven ${loc.wovenNumber}`}</span>}
              </span>
              <span role="cell">{companyName(loc.company)}</span>
              <span role="cell">{loc.state}</span>
              <span role="cell">
                {loc.salonCode ? (
                  <Link href={salonLink(loc.salonCode, "hvac")} className="font-semibold text-bronze hover:underline" title="View HVAC records" aria-label={`HVAC records for ${loc.name}`}>
                    View
                  </Link>
                ) : (
                  <span aria-label="No data">{NO_DATA}</span>
                )}
              </span>
              <span role="cell">
                {loc.salonCode ? (
                  <Link href={salonLink(loc.salonCode, "plan")} className="font-semibold text-bronze hover:underline" aria-label={`Floorplan for ${loc.name}`}>
                    View
                  </Link>
                ) : (
                  <span aria-label="No data">{NO_DATA}</span>
                )}
              </span>
              {reporting && (
                <span role="cell" className="font-mono" aria-label={reporting.byLocation[loc.id] ? undefined : "No data"}>
                  {reporting.byLocation[loc.id]?.revenue != null ? formatValue(reporting.byLocation[loc.id].revenue, "currency").replace(/\.\d\d$/, "") : NO_DATA}
                </span>
              )}
              {reporting && (
                <span role="cell" className="font-mono" aria-label={reporting.byLocation[loc.id] ? undefined : "No data"}>
                  {reporting.byLocation[loc.id]?.tans != null ? formatValue(reporting.byLocation[loc.id].tans, "count") : NO_DATA}
                </span>
              )}
              <span role="cell" className="font-mono" aria-label="No data">
                {NO_DATA}
              </span>
              <span role="cell" className="font-mono" aria-label="No data">
                {NO_DATA}
              </span>
            </div>
          ))}
          {locations.length === 0 && (
            <p role="row" className="m-0 border-t border-rule px-[18px] py-4 text-sm text-muted">
              No locations match these filters.
            </p>
          )}
        </div>
      </section>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-3">
        <Card aria-label="Next L10" className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between">
            <CardTitle>
              Next L10 · {meetingDay}, {MEETING_TIME} CT
            </CardTitle>
            <Link href="/l10" className="text-[13px] font-semibold text-bronze hover:underline">
              Open
            </Link>
          </div>
          {NEXT_L10_PREVIEW.map((item) => (
            <div key={item.label} className="flex justify-between border-t border-rule py-2 text-sm">
              <span>{item.label}</span>
              <span className="font-mono text-muted">{item.minutes}m</span>
            </div>
          ))}
        </Card>
        <AssistantPanel />
      </div>
    </>
  );
}
