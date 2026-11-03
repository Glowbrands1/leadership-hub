"use client";

import { useMemo, useState } from "react";
import { Card, CardTitle, ChipSelect, KpiCard, PageHeader, cardClass, cx, numClass, tableClass, tableHeadClass } from "@/components/ui";
import {
  CURRENT_MONTH,
  PERIOD_LABELS,
  cogsPurchaseTargets,
  ebitda,
  grossProfit,
  kpiTrend,
  kpis,
  locationIdsForRegion,
  monthLabel,
  revenueTrend,
  summarize,
  variancePct,
  type Period,
  type PnlFigures,
} from "@/lib/data/financials";
import { getLocation } from "@/lib/data/locations";
import { formatCompactCurrency, formatCurrency, formatPercent, formatSignedPercent } from "@/lib/format";
import { REGION_OPTIONS } from "@/lib/options";
import type { RegionFilter } from "@/lib/types";

const PERIOD_OPTIONS = (["mtd", "lastMonth", "qtd", "ytd"] as const).map((p) => ({ value: p, label: PERIOD_LABELS[p] }));

const PNL_LINES: { label: string; value: (f: PnlFigures) => number; total?: boolean; strong?: boolean; cost?: boolean }[] = [
  { label: "Revenue", value: (f) => f.revenue, strong: true },
  { label: "COGS", value: (f) => f.cogs, cost: true },
  { label: "Gross profit", value: grossProfit, total: true },
  { label: "Labor", value: (f) => f.labor, cost: true },
  { label: "Occupancy", value: (f) => f.occupancy, cost: true },
  { label: "Marketing", value: (f) => f.marketing, cost: true },
  { label: "Other operating", value: (f) => f.other, cost: true },
  { label: "EBITDA", value: ebitda, total: true },
];

function periodTitle(period: Period): string {
  if (period === "lastMonth") return monthLabel("2026-09", "long");
  if (period === "ytd") return `YTD ${CURRENT_MONTH.slice(0, 4)}`;
  return monthLabel(CURRENT_MONTH, "long");
}

export function FinancialsView() {
  const [period, setPeriod] = useState<Period>("mtd");
  const [region, setRegion] = useState<RegionFilter>("ALL");

  const locationIds = useMemo(() => locationIdsForRegion(region), [region]);
  const summary = useMemo(() => summarize(period, locationIds), [period, locationIds]);
  const k = kpis(summary);
  const trend = useMemo(() => revenueTrend(locationIds), [locationIds]);
  const spark = useMemo(() => kpiTrend(locationIds), [locationIds]);
  const maxRevenue = Math.max(...trend.map((t) => t.revenue), 1);
  const cogsTargets = cogsPurchaseTargets(locationIds);

  return (
    <>
      <PageHeader eyebrow="FINANCIALS" title={`Executive financials · ${periodTitle(period)}`}>
        <ChipSelect label="Period" value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
        <ChipSelect label="Region" value={region} options={REGION_OPTIONS} onChange={setRegion} />
      </PageHeader>

      <section aria-label="Key numbers" className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4">
        <KpiCard
          label="Revenue"
          value={formatCompactCurrency(k.revenue)}
          testId="fin-revenue"
          sparkline={spark.map((t) => t.revenue)}
          sparklineLabel="Revenue, last 6 months"
        />
        <KpiCard
          label="EBITDA"
          value={formatCompactCurrency(k.ebitda)}
          testId="fin-ebitda"
          sparkline={spark.map((t) => t.ebitda)}
          sparklineLabel="EBITDA, last 6 months"
        />
        <KpiCard
          label="COGS vs target"
          value={formatPercent(k.cogsVsTarget)}
          testId="fin-cogs"
          sparkline={spark.map((t) => t.cogsVsTarget)}
          sparklineLabel="COGS vs target, last 6 months"
        />
        <KpiCard
          label="Labor %"
          value={formatPercent(k.laborPct)}
          testId="fin-labor"
          sparkline={spark.map((t) => t.laborPct)}
          sparklineLabel="Labor %, last 6 months"
        />
      </section>

      <div className="flex flex-wrap items-start gap-4">
        <section aria-label="P and L" className={cx(cardClass, "min-w-0 flex-[999_1_520px] overflow-hidden")}>
          <div className="px-5 py-4">
            <h2 className="m-0 text-base font-bold tracking-tight">Profit and loss</h2>
          </div>
          <div className="overflow-x-auto">
            <table className={cx(tableClass, "min-w-[560px]")} aria-label="Profit and loss">
              <thead className={tableHeadClass}>
                <tr>
                  <th scope="col">LINE</th>
                  {["ACTUAL", "BUDGET", "VARIANCE", "PRIOR YR"].map((h) => (
                    <th key={h} scope="col" className={numClass}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PNL_LINES.map((line) => {
                  const actual = line.value(summary.actual);
                  const budget = line.value(summary.budget);
                  const variance = variancePct(actual, budget);
                  // Spending under budget is favorable; revenue/profit over budget is favorable.
                  const favorable = line.cost ? variance <= 0 : variance >= 0;
                  return (
                    <tr key={line.label} className={cx(line.total && "bg-sunny/60! font-bold")}>
                      <th scope="row" className={cx(!line.strong && !line.total && "font-normal!")}>
                        {line.label}
                      </th>
                      <td className={numClass}>{formatCurrency(actual)}</td>
                      <td className={numClass}>{formatCurrency(budget)}</td>
                      <td
                        className={cx(numClass, !favorable && "text-[#8a1c1c]")}
                        title={favorable ? "Favorable to budget" : "Unfavorable to budget"}
                      >
                        {formatSignedPercent(variance)}
                      </td>
                      <td className={numClass}>{formatCurrency(line.value(summary.prior))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          <Card aria-label="Trend" hover className="flex flex-col gap-3">
            <CardTitle>Revenue trend</CardTitle>
            <div
              role="img"
              aria-label={`Monthly revenue: ${trend.map((t) => `${monthLabel(t.month)} ${formatCompactCurrency(t.revenue)}`).join(", ")}`}
              className="glass-tile box-border flex h-[140px] items-end gap-2 p-3"
            >
              {trend.map((t, i) => (
                <div
                  key={t.month}
                  title={`${monthLabel(t.month, "long")}: ${formatCurrency(t.revenue)}`}
                  className={cx("flex-1 rounded-md transition-opacity hover:opacity-80", i === trend.length - 1 ? "bg-gold" : "bg-bar")}
                  style={{ height: `${Math.max(8, (t.revenue / maxRevenue) * 100)}%` }}
                />
              ))}
            </div>
            <div className="-mt-1 flex gap-2 px-3 font-mono text-[11px] text-muted" aria-hidden>
              {trend.map((t) => (
                <span key={t.month} className="flex-1 text-center">
                  {monthLabel(t.month)}
                </span>
              ))}
            </div>
          </Card>
          <Card aria-label="COGS targets" hover className="flex flex-col gap-1">
            <CardTitle className="mb-2">COGS purchase targets</CardTitle>
            {cogsTargets.map((c) => (
              <div key={c.locationId} className="flex items-center justify-between gap-3 border-t border-line/50 py-2.5 text-sm">
                <span className="font-semibold">{getLocation(c.locationId)?.name}</span>
                <span className={cx("font-mono whitespace-nowrap tabular-nums", c.actual > c.target && "text-[#8a1c1c]")}>
                  {formatCurrency(c.actual)} / {formatCurrency(c.target)}
                </span>
              </div>
            ))}
            <div className="mt-1 text-xs text-muted">Actual purchases / monthly target</div>
          </Card>
        </div>
      </div>
    </>
  );
}
