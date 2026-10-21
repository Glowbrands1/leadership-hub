"use client";

import { useMemo, useState } from "react";
import { ChipSelect, KpiCard, PageHeader, cardClass, cx, tableHeadClass } from "@/components/ui";
import {
  CURRENT_MONTH,
  PERIOD_LABELS,
  cogsPurchaseTargets,
  ebitda,
  grossProfit,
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

const PL_ROW = "grid grid-cols-[2fr_1fr_1fr_1fr_1fr] items-center gap-3 px-[18px] py-3 text-sm";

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
  const maxRevenue = Math.max(...trend.map((t) => t.revenue), 1);
  const cogsTargets = cogsPurchaseTargets(locationIds);

  return (
    <>
      <PageHeader eyebrow="FINANCIALS" title={`Executive financials · ${periodTitle(period)}`}>
        <ChipSelect label="Period" value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
        <ChipSelect label="Region" value={region} options={REGION_OPTIONS} onChange={setRegion} />
      </PageHeader>

      <section aria-label="Key numbers" className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
        <KpiCard label="Revenue" value={formatCompactCurrency(k.revenue)} testId="fin-revenue" />
        <KpiCard label="EBITDA" value={formatCompactCurrency(k.ebitda)} testId="fin-ebitda" />
        <KpiCard label="COGS vs target" value={formatPercent(k.cogsVsTarget)} testId="fin-cogs" />
        <KpiCard label="Labor %" value={formatPercent(k.laborPct)} testId="fin-labor" />
      </section>

      <div className="flex flex-wrap items-start gap-4">
        <section aria-label="P and L" className={cx(cardClass, "min-w-0 flex-[999_1_520px] overflow-x-auto")}>
          <div className="min-w-[560px]" role="table" aria-label="Profit and loss">
            <div className="px-[18px] py-4">
              <h2 className="m-0 text-base font-bold">Profit and loss</h2>
            </div>
            <div role="row" className={cx(PL_ROW, tableHeadClass)}>
              {["LINE", "ACTUAL", "BUDGET", "VARIANCE", "PRIOR YR"].map((h) => (
                <span key={h} role="columnheader">
                  {h}
                </span>
              ))}
            </div>
            {PNL_LINES.map((line) => {
              const actual = line.value(summary.actual);
              const budget = line.value(summary.budget);
              const variance = variancePct(actual, budget);
              // Spending under budget is favorable; revenue/profit over budget is favorable.
              const favorable = line.cost ? variance <= 0 : variance >= 0;
              return (
                <div
                  key={line.label}
                  role="row"
                  className={cx(PL_ROW, "border-t border-rule", line.total && "bg-cream font-bold rounded-b-none")}
                >
                  <span role="cell" className={cx(line.strong && "font-semibold")}>
                    {line.label}
                  </span>
                  <span role="cell" className="font-mono">
                    {formatCurrency(actual)}
                  </span>
                  <span role="cell" className="font-mono">
                    {formatCurrency(budget)}
                  </span>
                  <span
                    role="cell"
                    className={cx("font-mono", !favorable && "text-[#8a1c1c]")}
                    title={favorable ? "Favorable to budget" : "Unfavorable to budget"}
                  >
                    {formatSignedPercent(variance)}
                  </span>
                  <span role="cell" className="font-mono">
                    {formatCurrency(line.value(summary.prior))}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          <section aria-label="Trend" className={cx(cardClass, "flex flex-col gap-3 p-5")}>
            <h2 className="m-0 text-base font-bold">Revenue trend</h2>
            <div
              role="img"
              aria-label={`Monthly revenue: ${trend.map((t) => `${monthLabel(t.month)} ${formatCompactCurrency(t.revenue)}`).join(", ")}`}
              className="box-border flex h-[140px] items-end gap-2 rounded-lg border-[1.5px] border-dashed border-field p-3"
            >
              {trend.map((t, i) => (
                <div
                  key={t.month}
                  title={`${monthLabel(t.month, "long")}: ${formatCurrency(t.revenue)}`}
                  className={cx("flex-1 rounded transition-opacity hover:opacity-80", i === trend.length - 1 ? "bg-gold" : "bg-bar")}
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
          </section>
          <section aria-label="COGS targets" className={cx(cardClass, "flex flex-col gap-1 p-5")}>
            <h2 className="m-0 mb-2 text-base font-bold">COGS purchase targets</h2>
            {cogsTargets.map((c) => (
              <div key={c.locationId} className="flex items-center justify-between gap-3 border-t border-rule py-2.5 text-sm">
                <span className="font-semibold">{getLocation(c.locationId)?.name}</span>
                <span className={cx("font-mono whitespace-nowrap", c.actual > c.target && "text-[#8a1c1c]")}>
                  {formatCurrency(c.actual)} / {formatCurrency(c.target)}
                </span>
              </div>
            ))}
            <div className="mt-1 text-xs text-muted">Actual purchases / monthly target</div>
          </section>
        </div>
      </div>
    </>
  );
}
