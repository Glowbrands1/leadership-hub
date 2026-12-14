"use client";

import { useMemo, useRef, useState } from "react";
import { Button, CardTitle, ChipSelect, EmptyState, cardClass, cx, numClass, tableClass, tableHeadClass } from "@/components/ui";
import { bcsAllStores, bcsSalesView, bcsStoreTable, type BcsAllStores, type BcsStoreTable } from "@/lib/bcs/figures";
import type { BcsImportResult, BcsLoad } from "@/lib/bcs/data.server";
import { BCS_METRICS, BCS_STORES, bcsStoreLabel, type BcsFact, type BcsWindow } from "@/lib/bcs/metrics";
import { formatPctChange } from "@/lib/figures/comp";
import { formatLongDate, parseIsoDate } from "@/lib/format";
import { formatValue, type Unit } from "@/lib/reporting/view-model";

/**
 * Buff City Soap on Financials: the Comp Report (year to date and period to date by store, against 2025) and Sales Totals (a day,
 * the week or the period by store), from the BCS Daily Summary / Consolidated workbooks a hub admin imports here. Only the seven
 * stores. A 2025 figure the report does not have reads "Pending"; nothing is filled in.
 */
type Ready = Extract<BcsLoad, { ok: true }>;
export type LoadBcsFn = (date: string | null) => Promise<BcsLoad>;
export type ImportBcsFn = (form: FormData) => Promise<BcsImportResult[]>;

const PENDING = "Pending";
const money = (v: number | null, unit: Unit) => (v === null ? "Unavailable" : formatValue(v, unit));
const weekday = (iso: string) => parseIsoDate(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const span = (start: string | null, end: string) => (start && start !== end ? `${formatLongDate(start)} – ${formatLongDate(end)}` : formatLongDate(end));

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
const Note = ({ children, testId }: { children: React.ReactNode; testId?: string }) => (
  <p className="m-0 rounded-lg bg-cream px-4 py-3 text-sm" data-testid={testId}>
    {children}
  </p>
);

/** Loads and keeps each through date's figures once. */
function useBcs(initial: BcsLoad | null, load?: LoadBcsFn) {
  const [base, setBase] = useState<Ready | null>(initial && initial.ok ? initial : null);
  const [failed, setFailed] = useState(initial !== null && !initial.ok);
  const [byDate, setByDate] = useState<Record<string, BcsFact[]>>(initial && initial.ok && initial.asOf ? { [initial.asOf]: initial.facts } : {});
  const [loading, setLoading] = useState(false);
  const pending = useRef(new Set<string>());

  async function want(date: string) {
    if (byDate[date] || !load || pending.current.has(date)) return;
    pending.current.add(date);
    setLoading(true);
    const res = await load(date);
    pending.current.delete(date);
    setLoading(false);
    if (res.ok && res.asOf === date) setByDate((m) => ({ ...m, [date]: res.facts }));
    else setFailed(true);
  }
  async function reload() {
    if (!load) return;
    const res = await load(null);
    if (!res.ok) return setFailed(true);
    setFailed(false);
    setBase(res);
    setByDate(res.asOf ? { [res.asOf]: res.facts } : {});
  }
  return { base, failed, byDate, loading, want, reload };
}

/* ── Comp Report ─────────────────────────────────────────────────────── */

function StoreTable({ t, title }: { t: BcsStoreTable; title: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cx(tableClass, "min-w-[640px]")} aria-label={title}>
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col">MEASURE</th>
            <th scope="col" className={numClass}>{t.year}</th>
            <th scope="col" className={numClass}>{t.priorYear}</th>
            <th scope="col" className={numClass}>CHANGE (%)</th>
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l) => (
            <tr key={l.code}>
              <th scope="row" className="font-semibold">{l.label}</th>
              <td className={numClass}>{money(l.current, l.unit)}</td>
              <td className={numClass}>{l.prior === null ? PENDING : formatValue(l.prior, l.unit)}</td>
              <td className={numClass}>{l.change === null ? PENDING : formatPctChange(l.change)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AllTable({ t, title }: { t: BcsAllStores; title: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cx(tableClass, "min-w-[640px]")} aria-label={title}>
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col">STORE</th>
            <th scope="col" className={numClass}>{t.priorYear + 1}</th>
            <th scope="col" className={numClass}>{t.priorYear}</th>
            <th scope="col" className={numClass}>CHANGE (%)</th>
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l) => (
            <tr key={l.number}>
              <th scope="row" className="font-semibold">{`${l.number} ${l.name}`}</th>
              <td className={numClass}>{money(l.current, t.unit)}</td>
              <td className={numClass}>{l.prior === null ? PENDING : formatValue(l.prior, t.unit)}</td>
              <td className={numClass}>{l.change === null ? PENDING : formatPctChange(l.change)}</td>
            </tr>
          ))}
          {t.total && (
            <tr className="font-bold" data-testid="bcs-all-stores-total">
              <th scope="row">{`All stores (${t.total.stores})`}</th>
              <td className={numClass}>{formatValue(t.total.current, t.unit)}</td>
              <td className={numClass}>{t.total.prior === null ? PENDING : formatValue(t.total.prior, t.unit)}</td>
              <td className={numClass}>{t.total.change === null ? PENDING : formatPctChange(t.total.change)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {t.total ? (
        <p className="m-0 mt-2 text-xs text-muted">
          The All stores row is added up from the stores above.
          {t.total.prior !== null && t.total.priorStores !== t.total.stores ? ` Its ${t.priorYear} figure and change cover only the ${t.total.priorStores} stores that have both years.` : ""}
        </p>
      ) : (
        <p className="m-0 mt-2 text-xs text-muted">This measure is a rate, so it is not added up across stores.</p>
      )}
    </div>
  );
}

const ALL = "all";

/** "Latest" plus each month that has an imported date, newest first. */
export function bcsMonthOptions(dates: { asOf: string }[]): { value: string; label: string }[] {
  const keys = [...new Set(dates.map((d) => d.asOf.slice(0, 7)))].sort().reverse();
  return [{ value: "", label: "Latest" }, ...keys.map((k) => ({ value: k, label: new Date(`${k}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) }))];
}
const METRIC_OPTIONS = BCS_METRICS.map((m) => ({ value: m.code as string, label: m.label }));

export function BcsCompPanel({ initial, load }: { initial: BcsLoad | null; load?: LoadBcsFn }) {
  const bcs = useBcs(initial, load);
  const [store, setStore] = useState("");
  const [date, setDate] = useState("");
  const [measure, setMeasure] = useState("net_sales_instore");
  const [month, setMonth] = useState("");
  const allDates = (bcs.base?.dates ?? []).filter((d) => d.windows.includes("ytd") || d.windows.includes("ptd"));
  const dates = month ? allDates.filter((d) => d.asOf.startsWith(month)) : allDates;
  const asOf = dates.some((d) => d.asOf === date) ? date : (dates[0]?.asOf ?? "");
  const facts = bcs.byDate[asOf];
  const tables = useMemo(() => {
    if (!facts) return null;
    if (store === ALL) return { ytdAll: bcsAllStores(facts, "ytd", measure), ptdAll: bcsAllStores(facts, "ptd", measure) };
    if (store) return { ytd: bcsStoreTable(facts, store, "ytd"), ptd: bcsStoreTable(facts, store, "ptd") };
    return null;
  }, [facts, store, measure]);

  if (bcs.failed && !bcs.base) return <EmptyState>The Buff City Soap figures could not be loaded just now. Please try again in a minute.</EmptyState>;
  if (!bcs.base || allDates.length === 0) {
    return (
      <Section title="Comp reports" subtitle="Buff City Soap">
        <Note testId="bcs-comp-empty">No BCS Daily Summary has been imported yet. A hub admin can import it below.</Note>
      </Section>
    );
  }
  const storeOptions = [{ value: "", label: "Select a store" }, { value: ALL, label: "All stores" }, ...BCS_STORES.map((s) => ({ value: s.number as string, label: `${s.number} ${s.name}` }))];
  const dateOptions = dates.map((d) => ({ value: d.asOf, label: `Through ${formatLongDate(d.asOf)}` }));
  const choose = (d: string) => (setDate(d), void bcs.want(d));
  const pickMonth = (m: string) => {
    setMonth(m);
    const next = (m ? allDates.filter((d) => d.asOf.startsWith(m)) : allDates)[0]?.asOf ?? "";
    setDate(next);
    if (next) void bcs.want(next);
  };
  const label = store === ALL ? "All stores" : bcsStoreLabel(store);

  return (
    <div className="flex flex-col gap-4" data-testid="bcs-comp-panel">
      <div className="flex flex-wrap items-center gap-2">
        <ChipSelect label="BCS store" value={store} options={storeOptions} onChange={setStore} />
        <ChipSelect label="BCS month" value={month} options={bcsMonthOptions(allDates)} onChange={pickMonth} />
        <ChipSelect label="Through date" value={asOf} options={dateOptions} onChange={choose} />
        {store === ALL && <ChipSelect label="BCS measure" value={measure} options={METRIC_OPTIONS} onChange={setMeasure} />}
        {bcs.loading && <span role="status" className="text-sm text-muted">Loading…</span>}
      </div>
      {bcs.base.synthetic && <Note>Synthetic example figures: not real.</Note>}
      {!store ? (
        <Section title="Comp reports" subtitle="Buff City Soap">
          <EmptyState>Select a store to see its year-to-date and period-to-date figures against 2025, or choose All stores.</EmptyState>
        </Section>
      ) : !facts ? (
        <Note>Loading that through date…</Note>
      ) : (
        (["ytd", "ptd"] as const).map((w) => {
          const title = w === "ytd" ? "Year-to-date comp report" : "Period-to-date comp report";
          const t = tables && (store === ALL ? (w === "ytd" ? tables.ytdAll : tables.ptdAll) : w === "ytd" ? tables.ytd : tables.ptd);
          const head = t ? ` · ${span(t.periodStart, t.periodEnd)} vs ${t.priorYear}` : "";
          const sub = `${label}${store === ALL ? ` · ${METRIC_OPTIONS.find((m) => m.value === measure)?.label}` : ""}${head} · from the BCS Daily Summary`;
          return (
            <Section key={w} title={title} subtitle={sub}>
              {!t ? (
                <Note testId={`bcs-${w}-not-loaded`}>No {w === "ytd" ? "year-to-date" : "period-to-date"} figures were imported for {formatLongDate(asOf)}. {w === "ytd" ? "They come from the YTD sheet of the BCS Daily Summary." : ""}</Note>
              ) : "lines" in t && store === ALL ? (
                <AllTable t={t as BcsAllStores} title={`${title}: all stores`} />
              ) : (
                <StoreTable t={t as BcsStoreTable} title={`${title}: ${label}`} />
              )}
            </Section>
          );
        })
      )}
      <p className="m-0 text-xs text-muted">
        &ldquo;Pending&rdquo; means the report has no 2025 figure for it yet (for example, year to date needs Revel data from Dec 29, 2025). Nothing is estimated.
      </p>
    </div>
  );
}

/* ── Sales Totals ────────────────────────────────────────────────────── */

const SALES_WINDOWS: { value: BcsWindow; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "wtd", label: "Week to Date" },
  { value: "ptd", label: "Period to Date" },
];

export function BcsSalesPanel({ initial, load }: { initial: BcsLoad | null; load?: LoadBcsFn }) {
  const bcs = useBcs(initial, load);
  const [win, setWin] = useState<BcsWindow>("day");
  const [date, setDate] = useState("");
  const [store, setStore] = useState<string>(ALL);
  const [month, setMonth] = useState("");
  const inMonth = (m: string) => (bcs.base?.dates ?? []).filter((d) => !m || d.asOf.startsWith(m));
  const dates = inMonth(month).filter((d) => d.windows.includes(win));
  const asOf = dates.some((d) => d.asOf === date) ? date : (dates[0]?.asOf ?? "");
  const facts = bcs.byDate[asOf];
  const view = useMemo(() => bcsSalesView(facts ?? [], win, store), [facts, win, store]);

  if (bcs.failed && !bcs.base) return <EmptyState>The Buff City Soap figures could not be loaded just now. Please try again in a minute.</EmptyState>;
  if (!bcs.base || (bcs.base.dates ?? []).length === 0) return <EmptyState>No BCS Daily Summary or Consolidated report has been imported yet. A hub admin can import it below.</EmptyState>;

  const pickWindow = (w: BcsWindow) => {
    setWin(w);
    const first = inMonth(month).find((d) => d.windows.includes(w))?.asOf;
    const keep = inMonth(month).some((d) => d.asOf === asOf && d.windows.includes(w));
    const next = keep ? asOf : (first ?? "");
    setDate(next);
    if (next) void bcs.want(next);
  };
  const choose = (d: string) => (setDate(d), void bcs.want(d));
  const pickMonth = (m: string) => {
    setMonth(m);
    const next = inMonth(m).find((d) => d.windows.includes(win))?.asOf ?? "";
    setDate(next);
    if (next) void bcs.want(next);
  };
  const storeOptions = [{ value: ALL, label: `All ${BCS_STORES.length}` }, ...BCS_STORES.map((s) => ({ value: s.number as string, label: `${s.number} ${s.name}` }))];
  const windowText = !asOf ? "" : win === "day" ? "One day" : `${SALES_WINDOWS.find((w) => w.value === win)?.label} · ${view.periodStart ? `${weekday(view.periodStart)} through ` : "through "}${weekday(asOf)}`;
  const anyPending = view.lines.some((l) => l.net !== null && l.prior === null);

  return (
    <div className="flex flex-col gap-4" data-testid="bcs-sales-panel">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="BCS window" className="inline-flex gap-1 rounded-xl bg-white/60 p-1 ring-1 ring-line/60">
          {SALES_WINDOWS.map((w) => (
            <button key={w.value} type="button" aria-pressed={win === w.value} onClick={() => pickWindow(w.value)} className={cx("min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors", win === w.value ? "bg-ink text-gold-head" : "text-ink hover:bg-white/70")}>
              {w.label}
            </button>
          ))}
        </div>
        <ChipSelect label="BCS month" value={month} options={bcsMonthOptions(bcs.base.dates ?? [])} onChange={pickMonth} />
        <ChipSelect label="BCS sales date" value={asOf} options={dates.length ? dates.map((d) => ({ value: d.asOf, label: weekday(d.asOf) })) : [{ value: "", label: "—" }]} onChange={choose} />
        <ChipSelect label="BCS stores" value={store} options={storeOptions} onChange={setStore} />
        {bcs.loading && <span role="status" className="text-sm text-muted">Loading…</span>}
      </div>
      <p className="m-0 text-xs text-muted" data-testid="bcs-sales-window">
        {asOf ? `Data through ${weekday(asOf)} · ${windowText} · from the BCS Daily Summary and Consolidated reports` : "No figures for this window have been imported yet."}
      </p>
      {bcs.base.synthetic && <Note>Synthetic example figures: not real.</Note>}

      {asOf && !facts ? (
        <Note>Loading that date…</Note>
      ) : asOf ? (
        <>
          <section aria-label="BCS sales totals" className={cx(cardClass, "flex flex-col gap-3 p-5")}>
            <CardTitle>{store === ALL ? `All ${view.selected} stores` : bcsStoreLabel(store)}</CardTitle>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-3">
              {view.cards.map((c) => (
                <div key={c.code} className="flex flex-col gap-1 rounded-xl bg-cream px-4 py-3" data-testid={`bcs-sales-card-${c.code}`}>
                  <div className="text-[11px] font-bold tracking-[0.12em] text-muted uppercase">{c.label}</div>
                  <div className="font-mono text-2xl font-medium tabular-nums">{formatValue(c.value, c.unit)}</div>
                  {c.note && <div className="text-xs text-muted">{c.note}</div>}
                  {c.value !== null && (
                    <div className="text-xs text-muted">
                      2025: {c.prior === null ? "pending" : formatValue(c.prior, c.unit)}
                      {c.change !== null ? ` · ${formatPctChange(c.change)}` : ""}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
          <section aria-label="BCS sales by store" className={cx(cardClass, "flex flex-col gap-3 overflow-hidden p-5")}>
            <CardTitle>In-store net sales by store</CardTitle>
            <div className="overflow-x-auto">
              <table className={cx(tableClass, "min-w-[640px]")} aria-label="BCS sales by store">
                <thead className={tableHeadClass}>
                  <tr>
                    <th scope="col">STORE</th>
                    <th scope="col" className={numClass}>NET SALES</th>
                    <th scope="col" className={numClass}>2025</th>
                    <th scope="col" className={numClass}>CHANGE (%)</th>
                    <th scope="col" className={numClass}>TRANSACTIONS</th>
                    <th scope="col" className={numClass}>$ / TRANSACTION</th>
                    <th scope="col" className={numClass}>LABOR %</th>
                  </tr>
                </thead>
                <tbody>
                  {view.lines.map((l) => (
                    <tr key={l.number}>
                      <th scope="row" className="font-semibold">{`${l.number} ${l.name}`}</th>
                      <td className={numClass}>{money(l.net, "currency")}</td>
                      <td className={numClass}>{l.net === null ? "—" : l.prior === null ? PENDING : formatValue(l.prior, "currency")}</td>
                      <td className={numClass}>{l.net === null ? "—" : l.change === null ? PENDING : formatPctChange(l.change)}</td>
                      <td className={numClass}>{money(l.transactions, "count")}</td>
                      <td className={numClass}>{money(l.aov, "currency")}</td>
                      <td className={numClass}>{l.laborPct === null ? "—" : formatValue(l.laborPct, "percent")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="m-0 text-xs text-muted">
              Labor % is the report&apos;s own figure.{anyPending ? " Pending: the report has no 2025 figure for that day yet (days read from the Consolidated pack's Daily Data carry 2026 only)." : ""}
            </p>
          </section>
        </>
      ) : null}
    </div>
  );
}

/* ── Import (hub admins) ─────────────────────────────────────────────── */

export function BcsImport({ importBcs, onImported }: { importBcs: ImportBcsFn; onImported?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<BcsImportResult[]>([]);
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setResults([]);
    try {
      const res = await importBcs(form);
      setResults(res);
      if (res.some((r) => r.ok && r.status === "imported")) onImported?.();
      if (input.current) input.current.value = "";
    } catch {
      setResults([{ ok: false, file: "", message: "The import could not be sent just now. Nothing was imported; try again in a minute." }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Import BCS reports" className={cx(cardClass, "flex flex-col gap-3 p-5")} data-testid="bcs-import">
      <div>
        <CardTitle>Import BCS reports</CardTitle>
        <p className="m-0 mt-1 text-xs text-muted">
          The BCS Daily Summary (Daily, WTD, PTD and YTD sheets) and the BCS Consolidated pack (Daily Data), as .xlsx with the same layout. Only the seven
          stores are kept; any other store is listed and left out. Importing a newer report for the same date replaces those figures; the same file twice changes nothing. Hub admins only.
        </p>
      </div>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-3">
        <input ref={input} type="file" name="files" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" multiple aria-label="BCS report files" className="text-sm" />
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Importing…" : "Import"}
        </Button>
      </form>
      {results.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm" role="status" data-testid="bcs-import-results">
          {results.map((r, i) => (
            <li key={i} className={r.ok ? "text-[#1b5e2a]" : "font-semibold text-[#8a1c1c]"}>
              {r.ok
                ? `${r.file}: ${r.status === "duplicate" ? "already imported, nothing changed" : "imported"} · through ${formatLongDate(r.asOf)} · ${r.stores} stores · sheets ${r.sheets.join(", ")}${r.skipped.length ? ` · left out (not one of the seven): ${r.skipped.join(", ")}` : ""}`
                : `${r.file ? `${r.file}: ` : ""}${r.message}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
