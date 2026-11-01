"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AssistantPanel } from "./AssistantPanel";
import { Badge, Card, CardTitle, ChipSelect, Eyebrow, KpiCard, cardClass, cx, numClass, tableClass, tableHeadClass } from "@/components/ui";
import { MEETING_TIME } from "@/lib/clock";
import { kpiTrend, kpis, locationCogsVsTarget, locationIdsForRegion, PERIOD_LABELS, summarize, type Period } from "@/lib/data/financials";
import { NEXT_L10_PREVIEW } from "@/lib/data/l10";
import { LOCATIONS } from "@/lib/data/locations";
import { formatCompactCurrency, formatPercent, parseIsoDate } from "@/lib/format";
import { useHvacUnits, useIssues, useTodos } from "@/lib/hub-state";
import { nextMeetingDate, worstHvacStatus } from "@/lib/status";
import { REGION_OPTIONS } from "@/lib/options";
import type { RegionFilter } from "@/lib/types";

const PERIOD_OPTIONS = (["week", "mtd", "qtd", "ytd"] as const).map((p) => ({ value: p, label: PERIOD_LABELS[p] }));

const SPARK = "last 6 months";

export function HomeView() {
  const [period, setPeriod] = useState<Period>("week");
  const [region, setRegion] = useState<RegionFilter>("ALL");
  const [hvac] = useHvacUnits();
  const [issues] = useIssues();
  const [todos] = useTodos();

  const locationIds = useMemo(() => locationIdsForRegion(region), [region]);
  const k = useMemo(() => kpis(summarize(period, locationIds)), [period, locationIds]);
  const trend = useMemo(() => kpiTrend(locationIds), [locationIds]);
  const locations = LOCATIONS.filter((l) => locationIds.includes(l.id));

  const meetingDay = parseIsoDate(nextMeetingDate()).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Eyebrow>HOME</Eyebrow>
          <h1 className="m-0 mt-1 text-[28px] leading-tight font-bold tracking-tight">Leadership overview</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <ChipSelect label="Period" size="sm" value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
          <ChipSelect label="Region" size="sm" value={region} options={REGION_OPTIONS} onChange={setRegion} />
        </div>
      </header>

      <section aria-label="Key numbers" className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4">
        <KpiCard
          label="Revenue"
          value={formatCompactCurrency(k.revenue)}
          testId="kpi-revenue"
          sparkline={trend.map((t) => t.revenue)}
          sparklineLabel={`Revenue, ${SPARK}`}
        />
        <KpiCard
          label="EBITDA"
          value={formatCompactCurrency(k.ebitda)}
          testId="kpi-ebitda"
          sparkline={trend.map((t) => t.ebitda)}
          sparklineLabel={`EBITDA, ${SPARK}`}
        />
        <KpiCard
          label="COGS vs target"
          value={formatPercent(k.cogsVsTarget)}
          testId="kpi-cogs"
          sparkline={trend.map((t) => t.cogsVsTarget)}
          sparklineLabel={`COGS vs target, ${SPARK}`}
        />
        <KpiCard
          label="Labor %"
          value={formatPercent(k.laborPct)}
          testId="kpi-labor"
          sparkline={trend.map((t) => t.laborPct)}
          sparklineLabel={`Labor %, ${SPARK}`}
        />
      </section>

      <section aria-label="Locations" className={cx(cardClass, "overflow-hidden")}>
        <div className="flex items-baseline justify-between px-5 py-4">
          <CardTitle>Locations</CardTitle>
          <Link href="/salon" className="text-[13px] font-semibold text-bronze-deep hover:underline">
            Salon details
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className={cx(tableClass, "min-w-[640px]")} aria-label="Locations">
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col">LOCATION</th>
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
              {locations.map((loc) => {
                const openItems =
                  issues.filter((i) => i.locationId === loc.id).length +
                  todos.filter((t) => t.locationId === loc.id && !t.done).length;
                return (
                  <tr key={loc.id}>
                    <th scope="row" className="font-semibold">
                      {loc.name}
                    </th>
                    <td>
                      <Link
                        href={`/salon?location=${loc.id}&tab=hvac`}
                        title="View HVAC records"
                        className="inline-flex rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze"
                      >
                        <Badge>{worstHvacStatus(hvac[loc.id] ?? loc.hvac)}</Badge>
                      </Link>
                    </td>
                    <td>
                      <Link href={`/salon?location=${loc.id}`} className="font-semibold text-bronze-deep hover:underline">
                        View
                      </Link>
                    </td>
                    <td className={numClass}>{formatPercent(locationCogsVsTarget(period, loc.id))}</td>
                    <td className={numClass}>
                      <Link href="/l10" className="hover:text-bronze-deep hover:underline">
                        {openItems}
                      </Link>
                    </td>
                  </tr>
                );
              })}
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
