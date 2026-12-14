"use client";

import { useMemo, useState } from "react";
import { SalesTotalsPanel } from "./SalesTotalsPanel";
import { BcsCompPanel, BcsImport, BcsSalesPanel, type ImportBcsFn, type LoadBcsFn } from "./BcsPanels";
import { bcsRevenueCard } from "@/lib/bcs/figures";
import type { BcsLoad } from "@/lib/bcs/data.server";
import { CardTitle, ChipSelect, EmptyState, PageHeader, PillTabs, cardClass, cx, numClass, tableClass, tableHeadClass } from "@/components/ui";
import { RevenueCards } from "@/components/RevenueCards";
import { MEASURE_ORDER, STC_SALONS, allStoresTable, formatCompChange, formatCompValue, storeCompTable, type AllStoresTable, type Descriptors, type RevenueCard, type StoreCompTable } from "@/lib/figures/comp";
import type { DateSheets, SalesLoad } from "@/lib/figures/data.server";
import { formatLongDate } from "@/lib/format";
import { compStemLabel, type CompRow, type CompSheet } from "@/lib/reporting/view-model";

export interface FinancialsData {
  stc: RevenueCard;
  /** The latest month-to-date chain figure, and the months a person can pick for the cards. */
  mtdCard?: RevenueCard;
  months?: { value: string; label: string }[];
  synthetic: boolean;
  ytd: { periodEnd: string; rows: CompRow[] } | null;
  rolling: { periodEnd: string; rows: CompRow[] } | null;
  mtd: { periodEnd: string; rows: CompRow[] } | null;
  descriptors: Record<string, Descriptors>;
  /** Every comp report date received, newest first (the report-date selector). */
  dates: string[];
  /** The report date the rank and quintile come from; it is not the year-to-date date and is always shown beside them. */
  descriptorsDate: string | null;
  /** Buff City Soap: the newest imported BCS figures (null: not loaded, so its views say "Not connected yet"), and whether this person may import. */
  bcs?: BcsLoad | null;
  canImportBcs?: boolean;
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

function AllTable({ t, title }: { t: AllStoresTable; title: string }) {
  const money = (v: number | null) => formatCompValue(v, t.unit);
  return (
    <div className="overflow-x-auto">
      <table className={cx(tableClass, "min-w-[640px]")} aria-label={`${title}: all stores`}>
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col">STORE</th>
            <th scope="col" className={numClass}>{t.year}</th>
            {t.priorYear !== null && <th scope="col" className={numClass}>{t.priorYear}</th>}
            {t.priorYear !== null && <th scope="col" className={numClass}>CHANGE (%)</th>}
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l) => (
            <tr key={l.code}>
              <th scope="row" className="font-semibold">{`${l.storeNumber} ${l.name}`}</th>
              <td className={numClass}>{money(l.current)}</td>
              {t.priorYear !== null && <td className={numClass}>{money(l.prior)}</td>}
              {t.priorYear !== null && <td className={numClass}>{formatCompChange(l.change)}</td>}
            </tr>
          ))}
          {t.total && (
            <tr className="font-bold" data-testid="all-stores-total">
              <th scope="row">{`All stores (${t.total.stores})`}</th>
              <td className={numClass}>{money(t.total.current)}</td>
              <td className={numClass}>{money(t.total.prior)}</td>
              <td className={numClass}>{formatCompChange(t.total.change)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {t.total && <p className="m-0 mt-2 text-xs text-muted">The All stores row is added up from the stores above that have both years; its change is worked out from those two totals.</p>}
    </div>
  );
}

const MEASURE_OPTIONS = MEASURE_ORDER.map((m) => ({ value: m as string, label: compStemLabel(m) }));
const ALL = "all";

type Picked = { date: string; sheets: DateSheets };

export function FinancialsView({ data, loadDate, loadSales, loadBcs, importBcs }: { data: FinancialsData; loadDate?: (date: string) => Promise<{ ok: true; sheets: DateSheets } | { ok: false }>; loadSales?: (date: string | null) => Promise<SalesLoad>; loadBcs?: LoadBcsFn; importBcs?: ImportBcsFn }) {
  const [tab, setTab] = useState<"comp" | "sales">("comp");
  const [brand, setBrand] = useState<Brand>("stc");
  const [store, setStore] = useState("");
  const [year, setYear] = useState("2026");
  const [measure, setMeasure] = useState("total_revenue");
  const [date, setDate] = useState("");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [dateStatus, setDateStatus] = useState<"idle" | "loading" | "error">("idle");
  // Bumped after an import, so the BCS views start again from the page's refreshed figures.
  const [bcsVersion, setBcsVersion] = useState(0);
  const bcsData = data.bcs ?? null;
  const bcsCards = useMemo(
    () => (bcsData && bcsData.ok ? { ytd: bcsRevenueCard(bcsData.facts, "ytd"), ptd: bcsRevenueCard(bcsData.facts, "ptd"), dates: bcsData.dates, load: loadBcs, synthetic: bcsData.synthetic } : undefined),
    [bcsData, loadBcs],
  );
  const y = Number(year);
  const isAll = store === ALL;
  const salon = STC_SALONS.find((s) => s.code === store);

  // A chosen report date replaces the latest sheets; a sheet that report date did not carry says so (never filled from another date).
  const usingDate = date !== "" && picked?.date === date;
  const ytdData = usingDate ? picked.sheets.ytd : data.ytd;
  const rollingData = usingDate ? picked.sheets.rolling : data.rolling;
  const mtd2024Data = usingDate ? picked.sheets.mtd : data.mtd;

  async function chooseDate(d: string) {
    setDate(d);
    if (d === "" || !loadDate) return setDateStatus("idle");
    setDateStatus("loading");
    const res = await loadDate(d);
    if (res.ok) {
      setPicked({ date: d, sheets: res.sheets });
      setDateStatus("idle");
    } else setDateStatus("error");
  }

  const ytd = useMemo(() => (salon && ytdData ? storeCompTable(ytdData.rows, salon.code, "ytd", y) : null), [ytdData, salon, y]);
  // Month to date: the current-year-vs-2025 sheet for 2026 and 2025; the vs-2024 sheet when 2024 is chosen (it shows 2026 against 2024).
  const mtdSheet: CompSheet = y === 2024 ? "mtd" : "rolling";
  const mtdData = y === 2024 ? mtd2024Data : rollingData;
  const mtd = useMemo(
    () => (salon && mtdData ? storeCompTable(mtdData.rows, salon.code, mtdSheet, y === 2024 ? 2026 : y) : null),
    [mtdData, mtdSheet, salon, y],
  );
  const ytdAll = useMemo(() => (isAll && ytdData ? allStoresTable(ytdData.rows, "ytd", y, measure) : null), [isAll, ytdData, y, measure]);
  const mtdAll = useMemo(() => (isAll && mtdData ? allStoresTable(mtdData.rows, mtdSheet, y === 2024 ? 2026 : y, measure) : null), [isAll, mtdData, mtdSheet, y, measure]);

  const storeOptions = [{ value: "", label: "Select a store" }, { value: ALL, label: "All stores" }, ...STC_SALONS.map((s) => ({ value: s.code, label: `${s.storeNumber} ${s.name}` }))];
  const dateOptions = [{ value: "", label: "Latest report" }, ...data.dates.map((d) => ({ value: d, label: formatLongDate(d) }))];
  const notLoadedYtd = !ytdData ? (date ? "The year-to-date comp report was not received for this report date. Year-to-date reports arrive at month end." : "The year-to-date comp report has not been loaded yet.") : null;
  const notLoadedMtd = !mtdData ? (y === 2024 ? "The month-to-date comparison with 2024 is not available for this report date." : date ? "No month-to-date comp report was received for this report date." : "The month-to-date comp report has not been loaded yet. It arrives with the next comp report email.") : null;

  return (
    <>
      <PageHeader eyebrow="FINANCIALS" title="Financials">
        {(tab === "comp" || bcsData) && <ChipSelect label="Brand" value={brand} options={BRAND_OPTIONS} onChange={(b) => (setBrand(b), setStore(""))} />}
        {tab === "comp" && (brand === "stc" || !bcsData) && <ChipSelect label="Store" value={brand === "stc" ? store : ""} options={brand === "stc" ? storeOptions : [{ value: "", label: "Not connected yet" }]} onChange={setStore} />}
        {tab === "comp" && brand === "stc" && <ChipSelect label="Report date" value={date} options={dateOptions} onChange={chooseDate} />}
        {tab === "comp" && brand === "stc" && isAll && <ChipSelect label="Measure" value={measure} options={MEASURE_OPTIONS} onChange={setMeasure} />}
        {tab === "comp" && (brand === "stc" || !bcsData) && <ChipSelect label="Year" value={year} options={YEAR_OPTIONS} onChange={setYear} />}
      </PageHeader>

      {/* Always this year's year-to-date against last year, whichever year is chosen below. */}
      <RevenueCards stc={data.stc} mtd={data.mtdCard} months={data.months} loadDate={loadDate} synthetic={data.synthetic} bcs={bcsCards} />

      {loadSales && (
        <PillTabs
          tabs={[
            { id: "comp", label: "Comp Report" },
            { id: "sales", label: "Sales Totals" },
          ]}
          value={tab}
          onChange={setTab}
          label="Financials views"
          idPrefix="fin"
        />
      )}

      {brand === "bcs" && bcsData ? (
        <div key={bcsVersion} className="flex flex-col gap-4">
          {tab === "sales" && loadSales ? <BcsSalesPanel initial={bcsData} load={loadBcs} /> : <BcsCompPanel initial={bcsData} load={loadBcs} />}
          {data.canImportBcs && importBcs && <BcsImport importBcs={importBcs} onImported={() => setBcsVersion((v) => v + 1)} />}
        </div>
      ) : tab === "sales" && loadSales ? (
        <SalesTotalsPanel load={loadSales} />
      ) : (
      <>
      {dateStatus !== "idle" && (
        <p role="status" className="m-0 text-sm text-muted" data-testid="date-status">
          {dateStatus === "loading" ? "Loading that report date…" : "That report date could not be loaded just now. Showing the latest report instead; try again in a minute."}
        </p>
      )}

      {brand === "bcs" ? (
        <Section title="Comp reports" subtitle="Buff City Soap">
          <Note testId="bcs-comp-not-connected">Not connected yet. Buff City Soap has no comp report or revenue data in the Hub, so there is nothing to show for its stores.</Note>
        </Section>
      ) : isAll ? (
        <>
          <Section
            title="Year-to-date comp report"
            subtitle={`All stores · ${compStemLabel(measure)}${ytdData ? ` · through ${formatLongDate(ytdData.periodEnd)}` : ""}${ytdAll ? ` · ${ytdAll.priorYear ? `${ytdAll.year} vs ${ytdAll.priorYear}` : `${ytdAll.year} (reference only: no earlier-year comparison in this report)`}` : ""}`}
          >
            {notLoadedYtd ? (
              <Note testId="ytd-not-loaded">{notLoadedYtd}</Note>
            ) : y === 2024 ? (
              <Note testId="ytd-2024-unavailable">Not available. The year-to-date comp report has no comparison with 2024, and a 2024 figure is never worked out from other numbers.</Note>
            ) : ytdAll ? (
              <AllTable t={ytdAll} title="Year-to-date comp report" />
            ) : (
              <Note>No store has this measure in the year-to-date report for {year}.</Note>
            )}
          </Section>
          <Section
            title="Month-to-date comp report"
            subtitle={`All stores · ${compStemLabel(measure)}${mtdData ? ` · as of ${formatLongDate(mtdData.periodEnd)}` : ""}${mtdAll ? ` · ${mtdAll.priorYear ? `${mtdAll.year} vs ${mtdAll.priorYear}` : `${mtdAll.year} (reference only: no earlier-year comparison in this report)`}` : ""}`}
          >
            {notLoadedMtd ? (
              <Note testId="mtd-not-loaded">{notLoadedMtd}</Note>
            ) : mtdAll ? (
              <AllTable t={mtdAll} title="Month-to-date comp report" />
            ) : (
              <Note>No store has this measure in the month-to-date report. The month-to-date sheet carries fewer measures; pick another.</Note>
            )}
          </Section>
        </>
      ) : !salon ? (
        <Section title="Comp reports" subtitle="Sun Tan City">
          <EmptyState>Select a store to see its year-to-date and month-to-date comp reports, or choose All stores.</EmptyState>
        </Section>
      ) : (
        <>
          <RankLine d={data.descriptors[salon.code]} date={data.descriptorsDate} />
          <Section
            title="Year-to-date comp report"
            subtitle={`${salon.storeNumber} ${salon.name}${ytdData ? ` · through ${formatLongDate(ytdData.periodEnd)}` : ""}${ytd ? ` · ${ytd.priorYear ? `${ytd.year} vs ${ytd.priorYear}` : `${ytd.year} (reference only: no earlier-year comparison in this report)`}` : ""}`}
          >
            {notLoadedYtd ? (
              <Note testId="ytd-not-loaded">{notLoadedYtd}</Note>
            ) : y === 2024 ? (
              <Note testId="ytd-2024-unavailable">Not available. The year-to-date comp report has no comparison with 2024, and a 2024 figure is never worked out from other numbers.</Note>
            ) : ytd ? (
              <Table t={ytd} storeName={salon.name} title="Year-to-date comp report" />
            ) : (
              <Note>This store has no year-to-date figures for {year} in this report.</Note>
            )}
          </Section>
          <Section
            title="Month-to-date comp report"
            subtitle={`${salon.storeNumber} ${salon.name}${mtdData ? ` · as of ${formatLongDate(mtdData.periodEnd)}` : ""}${mtd ? ` · ${mtd.priorYear ? `${mtd.year} vs ${mtd.priorYear}` : `${mtd.year} (reference only: no earlier-year comparison in this report)`}` : ""}`}
          >
            {notLoadedMtd ? (
              <Note testId="mtd-not-loaded">{notLoadedMtd}</Note>
            ) : mtd ? (
              <Table t={mtd} storeName={salon.name} title="Month-to-date comp report" />
            ) : (
              <Note>This store has no month-to-date figures for {year} in this report.</Note>
            )}
          </Section>
        </>
      )}
      </>
      )}
    </>
  );
}
