"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Card, CardTitle, ChipSelect, EmptyState, cardClass, cx, numClass, tableClass, tableHeadClass } from "@/components/ui";
import { RevenueCards, type BcsCards, type LoadDateFn } from "@/components/RevenueCards";
import type { RevenueCard } from "@/lib/figures/comp";
import { leaseFlag } from "@/lib/figures/lease";
import { MEETING_DAY, MEETING_TIME, weekdayName } from "@/lib/clock";
import { centralMinutes, centralToday, nextL10 as nextL10From } from "@/lib/next-l10";
import { COMPANY_OPTIONS, filterLocations, salonLink, STATE_OPTIONS, type CompanyFilter, type StateFilter } from "@/lib/data/company-locations";
import { agendaFor } from "@/lib/meetings/config";
import { bcsLeaseHref, stcLeaseHref } from "@/lib/salon/navigation";
import { formatLongDate } from "@/lib/format";
import type { BcsHomeMtd, BcsHomePtd } from "@/lib/bcs/figures";
import type { CompanyLocation } from "@/lib/data/company-locations";
import { STALE_AFTER_DAYS, daysOld, formatValue, type HomeReporting } from "@/lib/reporting/view-model";

const NO_DATA = "—";
/** On a phone the Locations rows are stacked cards (globals.css .stack-on-phone): numbers start at the left like every other field. */
const PHONE_LEFT = "max-[847px]:text-left!";

/** `reporting` is null unless Reporting is switched on, the person may read it, and a Sales Totals report has arrived: then Home is exactly as it always was. */
export interface HomeFigures {
  stc: RevenueCard;
  synthetic: boolean;
  /** Month-to-date card, the months to pick from, and the loader for a chosen month. */
  mtd?: RevenueCard;
  months?: { value: string; label: string }[];
  loadDate?: LoadDateFn;
  /** Buff City Soap's imported figures; absent, its card says "Not connected yet". */
  bcs?: BcsCards;
}

/**
 * `reporting` is null unless Reporting is switched on, the person may read it, and a Sales Totals report has arrived. `figures` (the two
 * year-to-date revenue cards) is null unless the person may read reporting; the cards are then simply absent. `leases` maps a Salon Details
 * code to its lease end text, for the expiration flag; empty when the person may not read Salon Details. `bcsLeases` maps a BCS Lease Book
 * store key to its lease end date, for the Buff City Soap rows.
 */

const LEADERSHIP_AGENDA = agendaFor("leadership");

/** "Monday, Nov 16 · 9:00 AM CT" when the date is known (from today, in Central time), else "Monday · 9:00 AM CT". */
export function nextL10Label(nextL10Iso: string | null): string {
  if (!nextL10Iso) return `${weekdayName(MEETING_DAY)} · ${MEETING_TIME} CT`;
  const day = new Date(`${nextL10Iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
  return `${day} · ${MEETING_TIME} CT`;
}

/**
 * The next L10's date, kept current while the page stays open: it starts from the server's answer and is worked out
 * again every minute and whenever the tab comes back into view, so at 9:00 AM CT on meeting day it moves to next week
 * without a reload.
 */
export function useNextL10(initial: string | null, refreshMs = 60_000): string | null {
  const [iso, setIso] = useState(initial);
  useEffect(() => {
    const tick = () => setIso(nextL10From(centralToday(), centralMinutes()));
    const first = setTimeout(tick, 0); // right after mount, then every minute
    const id = setInterval(tick, refreshMs);
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshMs]);
  return iso;
}

export function HomeView({ reporting = null, todayIso = null, nextL10: nextL10Initial = null, figures = null, leases = {}, bcsLeases = {}, bcsMtd = null, bcsPtd = null }: { reporting?: HomeReporting | null; todayIso?: string | null; /** The next Leadership L10's date (YYYY-MM-DD), worked out from today in Central time. */ nextL10?: string | null; figures?: HomeFigures | null; leases?: Record<string, string>; bcsLeases?: Record<string, string>; /** Buff City Soap month-to-date in-store net sales per store (reporting viewers only). */ bcsMtd?: BcsHomeMtd | null; /** Buff City Soap fiscal period-to-date figures per store (reporting viewers only). */ bcsPtd?: BcsHomePtd | null }) {
  const [state, setState] = useState<StateFilter>("ALL");
  const [company, setCompany] = useState<CompanyFilter>("ALL");

  const locations = useMemo(() => filterLocations(company, state), [company, state]);

  // Real month-to-date Sales Totals figures: only for the locations the report placed. A sum is never shown as a company total.
  const age = reporting && todayIso ? daysOld(reporting.asOf, todayIso) : null;
  const nextL10 = useNextL10(nextL10Initial);
  // Split view: Sun Tan City reports by calendar month (Sales Totals), Buff City Soap by fiscal period (BCS Daily Summary).
  const stcLocations = locations.filter((l) => l.company === "sun-tan-city");
  const bcsLocations = locations.filter((l) => l.company === "buff-city-soap");

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[22px] leading-tight sm:text-[28px] font-bold tracking-tight">Leadership overview</h1>
        <div className="flex flex-wrap gap-2">
          <ChipSelect label="Company" size="sm" value={company} options={COMPANY_OPTIONS} onChange={setCompany} />
          <ChipSelect label="Region" size="sm" value={state} options={STATE_OPTIONS} onChange={setState} />
        </div>
      </header>

      {reporting && (
        <p className={"m-0 flex max-w-[95ch] flex-wrap items-center gap-x-4 gap-y-1 text-sm leading-relaxed"} data-testid="reporting-asof">
          <span>
            <strong>Sun Tan City month-to-date figures are real figures from the Sales Totals report, as of {formatLongDate(reporting.asOf)}.</strong>{" "}
            <span data-testid="reporting-grand-total-note">
              MTD sales is the report&apos;s Grand Total. Grand Total is the money taken at the salon&apos;s register. It does not include members&apos; monthly EFT
              dues, so it is not total revenue.
            </span>
          </span>
          {age !== null && age > STALE_AFTER_DAYS.sales && <span className="font-semibold text-warn-ink" data-testid="reporting-stale">May be out of date: {age} days old</span>}
          {reporting.synthetic && <span className="font-semibold" data-testid="reporting-synthetic">Synthetic example data: not real figures.</span>}
        </p>
      )}

      {figures && <RevenueCards stc={figures.stc} mtd={figures.mtd} months={figures.months} loadDate={figures.loadDate} synthetic={figures.synthetic} bcs={figures.bcs} />}

      <section aria-label="Locations" className={cx(cardClass, "overflow-hidden")}>
        <div className="px-5 py-4">
          <CardTitle>Locations</CardTitle>
        </div>
        {stcLocations.length > 0 && (
          <CompanyTable
            title="Sun Tan City"
            note={reporting ? `Month to date as of ${formatLongDate(reporting.asOf)} (Sales Totals).` : null}
            rows={stcLocations}
            withSalonLinks
            lease={(loc) => (loc.salonCode ? <LeaseCell href={stcLeaseHref(loc.salonCode)} name={loc.name} expires={leases[loc.salonCode]} todayIso={todayIso} /> : null)}
            figures={
              reporting
                ? [
                    { head: "MTD sales", label: "MTD sales", value: (l) => reporting.byLocation[l.id]?.revenue ?? null, unit: "currency" },
                    { head: "MTD tans", label: "MTD tans", value: (l) => reporting.byLocation[l.id]?.tans ?? null, unit: "count" },
                  ]
                : []
            }
          />
        )}
        {bcsLocations.length > 0 && (
          <CompanyTable
            title="Buff City Soap"
            testId="bcs-mtd-asof"
            note={bcsNote(bcsPtd, bcsMtd)}
            rows={bcsLocations}
            lease={(loc) => (loc.leaseBookKey ? <LeaseCell href={bcsLeaseHref(loc.leaseBookKey)} name={loc.name} expires={bcsLeases[loc.leaseBookKey]} todayIso={todayIso} /> : null)}
            figures={[
              ...(bcsPtd
                ? ([
                    { head: "PTD sales", label: "PTD sales", value: (l) => ptdOf(bcsPtd, l)?.sales ?? null, unit: "currency" },
                    { head: "vs 2025", label: "PTD vs 2025", value: (l) => vs2025(ptdOf(bcsPtd, l)), unit: "percent" },
                    { head: "PTD trans", label: "PTD transactions", value: (l) => ptdOf(bcsPtd, l)?.transactions ?? null, unit: "count" },
                  ] satisfies FigureColumn[])
                : []),
              ...(bcsMtd ? ([{ head: "MTD sales", label: "MTD sales", value: (l) => (l.bcsStoreNumber ? (bcsMtd.sales[l.bcsStoreNumber] ?? null) : null), unit: "currency" }] satisfies FigureColumn[]) : []),
            ]}
          />
        )}
        {locations.length === 0 && (
          <div className="px-5 pb-5">
            <EmptyState>No locations match these filters.</EmptyState>
          </div>
        )}
      </section>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-3">
        <Card aria-label="Next L10" hover className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between">
            <CardTitle>
              Next L10 · {nextL10Label(nextL10)}
            </CardTitle>
            <Link href="/meetings/leadership" className="text-[13px] font-semibold text-bronze-deep hover:underline">
              Open
            </Link>
          </div>
          {/* The Leadership L10's own agenda (the meeting page's sections and minutes), so the two never differ. */}
          <ol className="m-0 flex list-none flex-col p-0" aria-label="Leadership L10 agenda">
            {LEADERSHIP_AGENDA.map((item) => (
              <li key={item.key} className="flex justify-between border-t border-line/50 py-2.5 text-sm">
                <span>{item.title}</span>
                <span className="font-mono text-muted tabular-nums">{item.minutes}m</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}

interface FigureColumn {
  head: string;
  /** The field name on a phone (stacked cards). */
  label: string;
  value: (loc: CompanyLocation) => number | null;
  unit: "currency" | "count" | "percent";
}

const ptdOf = (ptd: BcsHomePtd, loc: CompanyLocation) => (loc.bcsStoreNumber ? ptd.byStore[loc.bcsStoreNumber] : undefined);
/** Change against the same period in 2025, only when both years are there (a missing 2025 stays a dash, never zero). */
const vs2025 = (e: { sales: number | null; prior: number | null } | undefined) => (e && e.sales != null && e.prior != null && e.prior !== 0 ? (e.sales - e.prior) / e.prior : null);

function bcsNote(ptd: BcsHomePtd | null, mtd: BcsHomeMtd | null): string | null {
  const parts: string[] = [];
  if (ptd) parts.push(`Period to date: ${ptd.periodStart ? `${formatLongDate(ptd.periodStart)} – ` : "through "}${formatLongDate(ptd.periodEnd)} (BCS fiscal period).`);
  if (mtd) parts.push(`MTD: ${formatLongDate(mtd.monthStart)} – ${formatLongDate(mtd.asOf)}, each store's days added up.`);
  if (ptd || mtd) parts.push("In-store net sales. Soap stores have no tans.");
  if (ptd?.synthetic || mtd?.synthetic) parts.push("Synthetic example data: not real figures.");
  return parts.length ? parts.join(" ") : null;
}

function showFigure(v: number | null, unit: FigureColumn["unit"]): string {
  if (v == null) return NO_DATA;
  if (unit === "percent") return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(1)}%`;
  return unit === "currency" ? formatValue(v, "currency").replace(/\.\d\d$/, "") : formatValue(v, "count");
}

/** One company's locations: its own columns and its own figures (Sun Tan City by month, Buff City Soap by fiscal period). */
function CompanyTable({ title, note, testId, rows, withSalonLinks = false, lease, figures }: { title: string; note: string | null; testId?: string; rows: CompanyLocation[]; withSalonLinks?: boolean; lease: (loc: CompanyLocation) => ReactNode; figures: FigureColumn[] }) {
  return (
    <div className="border-t border-line/60">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-3">
        <h3 className="m-0 text-base font-semibold">{title}</h3>
        {note && (
          <p className="m-0 text-xs text-muted" data-testid={testId}>
            {note}
          </p>
        )}
      </div>
      <div className="overflow-x-auto px-3 pb-3">
        {/* On a phone each location is a stacked card (globals.css .stack-on-phone): nothing cut off, no sideways scroll. */}
        <table className={cx(tableClass, "stack-on-phone [&_tbody>tr:first-child>td]:border-t-0", figures.length ? "min-w-[860px]" : "min-w-[640px]")} aria-label={`${title} locations`}>
          <thead className={cx(tableHeadClass, "bg-transparent [&_th]:bg-ink [&_th:first-child]:rounded-l-full [&_th:last-child]:rounded-r-full")}>
            <tr>
              <th scope="col">Location</th>
              <th scope="col">State</th>
              {withSalonLinks && <th scope="col">HVAC</th>}
              {withSalonLinks && <th scope="col">Floorplan</th>}
              <th scope="col">Leases</th>
              {figures.map((f) => (
                <th key={f.head} scope="col" className={numClass}>
                  {f.head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((loc) => {
              const leaseCell = lease(loc);
              return (
                <tr key={loc.id}>
                  <td className="font-semibold">
                    {loc.name}
                    {(loc.storeNumber || loc.wovenNumber) && (
                      <span className="ml-2 font-mono text-xs font-normal text-muted tabular-nums">{loc.storeNumber ? `#${loc.storeNumber}` : `Woven ${loc.wovenNumber}`}</span>
                    )}
                  </td>
                  <td data-label="State">{loc.state}</td>
                  {withSalonLinks && (
                    <td data-label="HVAC">
                      {loc.salonCode ? (
                        <Link href={salonLink(loc.salonCode, "hvac")} className="inline-flex min-h-7 items-center rounded-full bg-white/70 px-3 text-xs font-medium text-ink transition-colors hover:bg-white" title="View HVAC records" aria-label={`HVAC records for ${loc.name}`}>
                          View
                        </Link>
                      ) : (
                        <span aria-label="No data" className="text-muted">
                          {NO_DATA}
                        </span>
                      )}
                    </td>
                  )}
                  {withSalonLinks && (
                    <td data-label="Floorplan">
                      {loc.salonCode ? (
                        <Link href={salonLink(loc.salonCode, "plan")} className="inline-flex min-h-7 items-center rounded-full bg-white/70 px-3 text-xs font-medium text-ink transition-colors hover:bg-white" aria-label={`Floorplan for ${loc.name}`}>
                          View
                        </Link>
                      ) : (
                        <span aria-label="No data" className="text-muted">
                          {NO_DATA}
                        </span>
                      )}
                    </td>
                  )}
                  <td data-label="Leases" data-testid={`lease-${loc.id}`}>
                    {leaseCell ?? (
                      <span aria-label="No data" className="text-muted">
                        {NO_DATA}
                      </span>
                    )}
                  </td>
                  {figures.map((f) => {
                    const v = f.value(loc);
                    return (
                      <td key={f.head} data-label={f.label} className={cx(numClass, PHONE_LEFT, f.unit === "percent" && v != null && (v < 0 ? "text-[#8f2a1d]" : "text-[#1f6b3a]"))} aria-label={v != null ? undefined : "No data"}>
                        {showFigure(v, f.unit)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The Leases column: a link to that store's lease (STC or BCS Lease Book), and the expiration flag once a real lease end date is on file. */
function LeaseCell({ href, name, expires, todayIso }: { href: string; name: string; expires: string | undefined; todayIso: string | null }) {
  const flag = leaseFlag(expires, todayIso ?? undefined);
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Link href={href} className="inline-flex min-h-7 items-center rounded-full bg-white/70 px-3 text-xs font-medium text-ink transition-colors hover:bg-white" title="View the lease" aria-label={`Lease for ${name}`}>
        View
      </Link>
      {flag.kind === "days" && (
        <span
          data-testid="lease-flag"
          data-warning={flag.warning ? "true" : "false"}
          title={`Lease ends ${flag.endDate}`}
          className={cx("rounded-full border px-2 py-0.5 text-[11px] leading-none font-semibold whitespace-nowrap", flag.warning ? "border-[#8a4a00] bg-[#fdebd0] text-[#6b3a00]" : "border-line bg-cream text-ink")}
        >
          {flag.text}
        </span>
      )}
    </span>
  );
}
