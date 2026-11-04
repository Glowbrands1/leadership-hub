"use client";

import { useEffect, useMemo, useState } from "react";
import { CardTitle, ChipSelect, EmptyState, cardClass, cx, numClass, tableClass, tableHeadClass } from "@/components/ui";
import { STC_SALONS } from "@/lib/figures/comp";
import type { SalesLoad } from "@/lib/figures/data.server";
import { CHAIN_SCOPES, SALES_MEASURE_OPTIONS, measureUnit, salesView, type ChainScope, type SalesWindow } from "@/lib/figures/sales";
import { parseIsoDate } from "@/lib/format";
import { formatValue } from "@/lib/reporting/view-model";

const weekday = (iso: string) => parseIsoDate(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const firstOfMonth = (iso: string) => `${iso.slice(0, 7)}-01`;

/**
 * Ask Sunny's Sales Totals view: Previous Day / Month to Date, the report date, the chain scope, the metric and the salons. Read from the
 * Sales Totals report only, as the signed-in person.
 */
export function SalesTotalsPanel({ load, initial = null }: { load: (date: string | null) => Promise<SalesLoad>; initial?: SalesLoad | null }) {
  const [state, setState] = useState<SalesLoad | "loading">(initial ?? "loading");
  const [win, setWin] = useState<SalesWindow>("mtd");
  const [scope, setScope] = useState<ChainScope>("all_salons");
  const [measure, setMeasure] = useState("grand_total");
  const [salon, setSalon] = useState("all");

  async function fetchDate(d: string | null) {
    setState("loading");
    setState(await load(d));
  }
  useEffect(() => {
    if (initial) return;
    let live = true;
    load(null).then((r) => live && setState(r));
    return () => {
      live = false;
    };
  }, [initial, load]);

  const ready = state && state !== "loading" && state.ok ? state : null;
  const asOf = ready?.asOf ?? null;
  const view = useMemo(() => salesView(ready?.rows ?? [], win, salon, scope, measure), [ready, win, salon, scope, measure]);
  const unit = measureUnit(measure);

  const dateOptions = (ready?.dates ?? []).map((d) => ({ value: d, label: weekday(d) }));
  const salonOptions = [{ value: "all", label: `All ${STC_SALONS.length}` }, ...STC_SALONS.map((s) => ({ value: s.code, label: `${s.storeNumber} ${s.name}` }))];
  const windowText = asOf ? (win === "mtd" ? `Month to date · ${weekday(firstOfMonth(asOf))} through ${weekday(asOf)}` : `Previous day · ${weekday(asOf)}`) : "";

  if (state === "loading" && !ready) return <p className="m-0 text-sm text-muted" role="status">Loading Sales Totals…</p>;
  if (state && state !== "loading" && !state.ok) return <EmptyState>Sales Totals could not be loaded just now. Please try again in a minute.</EmptyState>;
  if (ready && !asOf) return <EmptyState>No Sales Totals report has been received yet. It arrives with the daily Sales Totals email.</EmptyState>;

  return (
    <div className="flex flex-col gap-4" data-testid="sales-totals-panel">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Window" className="inline-flex gap-1 rounded-xl bg-white/60 p-1 ring-1 ring-line/60">
          {(["daily", "mtd"] as const).map((w) => (
            <button key={w} type="button" aria-pressed={win === w} onClick={() => setWin(w)} className={cx("min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors", win === w ? "bg-ink text-gold-head" : "text-ink hover:bg-white/70")}>
              {w === "daily" ? "Previous Day" : "Month to Date"}
            </button>
          ))}
        </div>
        <ChipSelect label="Sales date" value={asOf ?? ""} options={dateOptions.length ? dateOptions : [{ value: "", label: "—" }]} onChange={(d) => void fetchDate(d)} />
        <ChipSelect label="Chain scope" value={scope} options={CHAIN_SCOPES} onChange={setScope} />
        <ChipSelect label="Metric" value={measure} options={SALES_MEASURE_OPTIONS} onChange={setMeasure} />
        <ChipSelect label="Salons" value={salon} options={salonOptions} onChange={setSalon} />
        {state === "loading" && <span role="status" className="text-sm text-muted">Loading…</span>}
      </div>
      <p className="m-0 text-xs text-muted" data-testid="sales-window">
        Data through {asOf ? weekday(asOf) : ""} · {windowText} · from the daily Sales Totals email
      </p>

      <section aria-label="Sales totals" className={cx(cardClass, "flex flex-col gap-3 p-5")}>
        <CardTitle>{salon === "all" ? `All ${view.selected} salons in this delivery` : (STC_SALONS.find((s) => s.code === salon)?.name ?? "Salon")}</CardTitle>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-3">
          {view.cards.map((c) => (
            <div key={c.code} className="flex flex-col gap-1 rounded-xl bg-cream px-4 py-3" data-testid={`sales-card-${c.code}`}>
              <div className="text-[11px] font-bold tracking-[0.12em] text-muted uppercase">{c.code === "grand_total" ? "Total Sales" : c.kind === "ppta" ? "PPTA (weighted by tans)" : `Total ${c.label}`}</div>
              <div className="font-mono text-2xl font-medium tabular-nums">{formatValue(c.value, c.unit)}</div>
              <div className="text-xs text-muted">
                {c.value === null ? "Not reported" : c.kind === "ppta" ? `Weighted by tans across ${c.salons} salons` : `Sum across ${c.salons} salons`}
              </div>
              {c.average !== null && c.salons > 1 && <div className="text-xs text-muted">Average per selected salon {formatValue(c.average, c.unit)}</div>}
              {c.chain && (
                <div className="text-xs text-muted">
                  {CHAIN_SCOPES.find((s) => s.value === scope)?.label} average per salon {formatValue(c.chain.value, c.unit)}
                  {c.chain.salons ? ` (${c.chain.salons} salons)` : ""}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Sales by salon" className={cx(cardClass, "flex flex-col gap-3 overflow-hidden p-5")}>
        <CardTitle>{SALES_MEASURE_OPTIONS.find((m) => m.value === measure)?.label} by salon</CardTitle>
        <div className="overflow-x-auto">
          <table className={cx(tableClass, "min-w-[420px]")} aria-label="Sales Totals by salon">
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col">SALON</th>
                <th scope="col" className={numClass}>{win === "mtd" ? "MONTH TO DATE" : "PREVIOUS DAY"}</th>
              </tr>
            </thead>
            <tbody>
              {view.lines.map((l) => (
                <tr key={l.code}>
                  <th scope="row" className="font-semibold">{`${l.storeNumber} ${l.name}`}</th>
                  <td className={numClass}>{l.value === null ? "Unavailable" : formatValue(l.value, unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="m-0 text-xs text-muted">The chain average rows come from the report&apos;s own summary (an average per salon over the whole chain, not a total). PPTA is a rate: it is combined only by weighting each salon by its tans.</p>
      </section>
    </div>
  );
}
