"use client";

import { useMemo, useState } from "react";
import { CardTitle, ChipSelect, EmptyState, PageHeader, cardClass, cx, numClass, tableClass, tableHeadClass } from "@/components/ui";
import { RevenueCards } from "@/components/RevenueCards";
import { STC_SALONS, formatCompChange, formatCompValue, storeCompTable, type Descriptors, type RevenueCard, type StoreCompTable } from "@/lib/figures/comp";
import { formatLongDate } from "@/lib/format";
import type { CompRow, CompSheet } from "@/lib/reporting/view-model";

export interface FinancialsData {
  stc: RevenueCard;
  synthetic: boolean;
  ytd: { periodEnd: string; rows: CompRow[] } | null;
  rolling: { periodEnd: string; rows: CompRow[] } | null;
  mtd: { periodEnd: string; rows: CompRow[] } | null;
  descriptors: Record<string, Descriptors>;
  /** The report date the rank and quintile come from; it is not the year-to-date date and is always shown beside them. */
  descriptorsDate: string | null;
}

type Brand = "stc" | "bcs";
const BRAND_OPTIONS: { value: Brand; label: string }[] = [
  { value: "stc", label: "Sun Tan City" },
  { value: "bcs", label: "Buff City Soap" },
];
/** The year selector, as in Ask Sunny: the current year by default, with earlier years for reference. */
export const YEAR_OPTIONS = [2026, 2025, 2024].map((y) => ({ value: String(y), label: y === 2026 ? `${y} (current)` : String(y) }));

function Table({ t, storeName, title }: { t: StoreCompTable; storeName: string; title: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cx(tableClass, "min-w-[640px]")} aria-label={`${title}: ${storeName}`}>
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col">MEASURE</th>
            <th scope="col" className={numClass}>
              {t.year}
            </th>
            {t.priorYear !== null && (
              <th scope="col" className={numClass}>
                {t.priorYear}
              </th>
            )}
            {t.priorYear !== null && (
              <th scope="col" className={numClass}>
                CHANGE (%)
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l) => (
            <tr key={l.code}>
              <th scope="row" className="font-semibold">
                {l.label}
              </th>
              <td className={numClass}>{formatCompValue(l.current, l.unit)}</td>
              {t.priorYear !== null && <td className={numClass}>{formatCompValue(l.prior, l.unit)}</td>}
              {t.priorYear !== null && <td className={numClass}>{formatCompChange(l.change)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={cx(cardClass, "flex flex-col gap-3 overflow-hidden p-5")}>
      <div>
        <CardTitle>{title}</CardTitle>
        {subtitle && <p className="m-0 mt-1 text-xs text-muted">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

/** The store's revenue rank and quintile, once, with the date of the report they come from (never implied to be the year-to-date date). */
function RankLine({ d, date }: { d: Descriptors | undefined; date: string | null }) {
  const has = d && (d.rank !== null || d.quintile !== null);
  return (
    <p className="m-0 rounded-lg bg-cream px-4 py-3 text-sm" data-testid="rank-line">
      <strong>Revenue rank:</strong> {has && d.rank !== null ? `#${d.rank}` : "Unavailable"} · <strong>Quintile:</strong> {has && d.quintile !== null ? d.quintile : "Unavailable"}
      {has && date ? <span className="text-muted"> · as of the {formatLongDate(date)} report (the source&apos;s own ranking, not tied to the dates of the tables below)</span> : null}
    </p>
  );
}

const Note = ({ children, testId }: { children: React.ReactNode; testId?: string }) => (
  <p className="m-0 rounded-lg bg-cream px-4 py-3 text-sm" data-testid={testId}>
    {children}
  </p>
);

export function FinancialsView({ data }: { data: FinancialsData }) {
  const [brand, setBrand] = useState<Brand>("stc");
  const [store, setStore] = useState("");
  const [year, setYear] = useState("2026");
  const y = Number(year);
  const salon = STC_SALONS.find((s) => s.code === store);

  const ytd = useMemo(() => (salon && data.ytd ? storeCompTable(data.ytd.rows, salon.code, "ytd", y) : null), [data.ytd, salon, y]);
  // Month to date: the current-year-vs-2025 sheet for 2026 and 2025; the vs-2024 sheet when 2024 is chosen (it shows 2026 against 2024).
  const mtdSheet: CompSheet = y === 2024 ? "mtd" : "rolling";
  const mtdData = y === 2024 ? data.mtd : data.rolling;
  const mtd = useMemo(
    () => (salon && mtdData ? storeCompTable(mtdData.rows, salon.code, mtdSheet, y === 2024 ? 2026 : y) : null),
    [mtdData, mtdSheet, salon, y],
  );

  const storeOptions = [{ value: "", label: "Select a store" }, ...STC_SALONS.map((s) => ({ value: s.code, label: `${s.storeNumber} ${s.name}` }))];

  return (
    <>
      <PageHeader eyebrow="FINANCIALS" title="Financials">
        <ChipSelect label="Brand" value={brand} options={BRAND_OPTIONS} onChange={(b) => (setBrand(b), setStore(""))} />
        <ChipSelect label="Store" value={brand === "stc" ? store : ""} options={brand === "stc" ? storeOptions : [{ value: "", label: "Not connected yet" }]} onChange={setStore} />
        <ChipSelect label="Year" value={year} options={YEAR_OPTIONS} onChange={setYear} />
      </PageHeader>

      {/* Always this year's year-to-date against last year, whichever year is chosen below. */}
      <RevenueCards stc={data.stc} synthetic={data.synthetic} />

      {brand === "bcs" ? (
        <Section title="Comp reports" subtitle="Buff City Soap">
          <Note testId="bcs-comp-not-connected">Not connected yet. Buff City Soap has no comp report or revenue data in the Hub, so there is nothing to show for its stores.</Note>
        </Section>
      ) : !salon ? (
        <Section title="Comp reports" subtitle="Sun Tan City">
          <EmptyState>Select a store to see its year-to-date and month-to-date comp reports.</EmptyState>
        </Section>
      ) : (
        <>
          <RankLine d={data.descriptors[salon.code]} date={data.descriptorsDate} />
          <Section
            title="Year-to-date comp report"
            subtitle={`${salon.storeNumber} ${salon.name}${data.ytd ? ` · through ${formatLongDate(data.ytd.periodEnd)}` : ""}${ytd ? ` · ${ytd.priorYear ? `${ytd.year} vs ${ytd.priorYear}` : `${ytd.year} (reference only: no earlier-year comparison in this report)`}` : ""}`}
          >
            {!data.ytd ? (
              <Note testId="ytd-not-loaded">The year-to-date comp report has not been loaded yet.</Note>
            ) : y === 2024 ? (
              <Note testId="ytd-2024-unavailable">Not available. The year-to-date comp report has no comparison with 2024, and a 2024 figure is never worked out from other numbers.</Note>
            ) : ytd ? (
              <Table t={ytd} storeName={salon.name} title="Year-to-date comp report" />
            ) : (
              <Note>This store has no year-to-date figures for {year} in the latest report.</Note>
            )}
          </Section>
          <Section
            title="Month-to-date comp report"
            subtitle={`${salon.storeNumber} ${salon.name}${mtdData ? ` · as of ${formatLongDate(mtdData.periodEnd)}` : ""}${mtd ? ` · ${mtd.priorYear ? `${mtd.year} vs ${mtd.priorYear}` : `${mtd.year} (reference only: no earlier-year comparison in this report)`}` : ""}`}
          >
            {!mtdData ? (
              <Note testId="mtd-not-loaded">{y === 2024 ? "The month-to-date comparison with 2024 has not been loaded yet." : "The month-to-date comp report has not been loaded yet. It arrives with the next comp report email."}</Note>
            ) : mtd ? (
              <Table t={mtd} storeName={salon.name} title="Month-to-date comp report" />
            ) : (
              <Note>This store has no month-to-date figures for {year} in the latest report.</Note>
            )}
          </Section>
        </>
      )}
    </>
  );
}
