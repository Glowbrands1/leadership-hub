"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChipSelect, cardClass, cx } from "./ui";
import { STC_SALON_CODES, chainRevenue, directionOf, formatDollarChange, formatPctChange, formatWholeDollars, type Direction, type RevenueCard } from "@/lib/figures/comp";
import type { DateSheets } from "@/lib/figures/data.server";
import { bcsRevenueCard, type BcsRevenueCard } from "@/lib/bcs/figures";
import type { BcsDate, BcsLoad } from "@/lib/bcs/data.server";
import { formatLongDate } from "@/lib/format";

/**
 * Buff City Soap's card reads the BCS Daily Summary figures a hub admin imports on Financials (src/lib/bcs). Without them (a page
 * that passes no `bcs`), the card says it is not connected instead of showing a number.
 */
export interface BcsCards {
  ytd: BcsRevenueCard;
  ptd: BcsRevenueCard;
  /** Every through date imported, newest first, with the windows each has. */
  dates: BcsDate[];
  load?: (date: string | null) => Promise<BcsLoad>;
  synthetic?: boolean;
}

const ARROW: Record<Direction, string> = { up: "▲", down: "▼", flat: "■" };
const WORD: Record<Direction, string> = { up: "Up", down: "Down", flat: "No change" };
// Dark text on the cream background (AA); direction is always also an arrow and a word.
const TONE: Record<Direction, string> = { up: "text-[#1b5e2a]", down: "text-[#8a1c1c]", flat: "text-muted" };
// The same up/down colours as a soft chip (the text colours above, at low opacity).
const CHIP: Record<Direction, string> = { up: "bg-[#1b5e2a]/10 ring-[#1b5e2a]/20", down: "bg-[#8a1c1c]/10 ring-[#8a1c1c]/20", flat: "bg-ink/5 ring-line/60" };

/** "Nov 30, 2026" -> "Nov 30": the year stays in the line under the number. */
const shortDate = (iso: string) => formatLongDate(iso).replace(/,\s*\d{4}$/, "");

/** Small "As of" pill beside the card label, so both cards show their date the same way. */
function AsOf({ date }: { date: string }) {
  return (
    <span className="asof-chip shrink-0 rounded-full px-2 py-0.5 text-[11px] leading-4 font-semibold whitespace-nowrap text-ink tabular-nums" title={`As of ${formatLongDate(date)}`}>
      As of {shortDate(date)}
    </span>
  );
}

/** The change against last year, as a raised chip: arrow, word, dollars, percent, and the year compared. */
function DeltaChip({ dir, children }: { dir: Direction; children: React.ReactNode }) {
  return <span className={cx("delta-chip inline-flex flex-wrap items-baseline gap-x-1.5 rounded-full px-2.5 py-1 text-sm font-semibold ring-1", TONE[dir], CHIP[dir])}>{children}</span>;
}

type Period = "ytd" | "mtd";
export type LoadDateFn = (date: string) => Promise<{ ok: true; sheets: DateSheets } | { ok: false }>;

/**
 * The two revenue cards at the top of Home and Financials: Sun Tan City from the Comp Report, Buff City Soap honestly not connected.
 * Year to date is the default; the person can switch to month to date and pick a month (the newest report in that month).
 */
export function RevenueCards({
  stc,
  mtd,
  months = [],
  loadDate,
  synthetic = false,
  bcs,
}: {
  stc: RevenueCard;
  /** The latest month-to-date figure (from the newest month-to-date report), when there is one. */
  mtd?: RevenueCard;
  /** Months that have a comp report: value is the newest report date in the month. */
  months?: { value: string; label: string }[];
  loadDate?: LoadDateFn;
  synthetic?: boolean;
  /** Buff City Soap's figures; absent: its card says "Not connected yet". */
  bcs?: BcsCards;
}) {
  const [period, setPeriod] = useState<Period>("ytd");
  const [month, setMonth] = useState("");
  const [loaded, setLoaded] = useState<{ date: string; period: Period; card: RevenueCard } | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [bcsLoaded, setBcsLoaded] = useState<{ date: string; period: Period; card: BcsRevenueCard } | null>(null);

  // Months to pick: every month with an STC comp report (value: its newest report date, as before), plus every month that has only a
  // BCS import (value: that month's newest BCS date), newest month first.
  const monthOptions = useMemo(() => {
    const stcKeys = new Set(months.map((m) => m.value.slice(0, 7)));
    const extra = new Map<string, string>();
    for (const d of bcs?.dates ?? []) {
      const key = d.asOf.slice(0, 7);
      if (!stcKeys.has(key) && (!extra.has(key) || d.asOf > extra.get(key)!)) extra.set(key, d.asOf);
    }
    const label = (iso: string) => new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    return [...months, ...[...extra.values()].map((v) => ({ value: v, label: label(v) }))].sort((a, b) => (a.value.slice(0, 7) < b.value.slice(0, 7) ? 1 : -1));
  }, [months, bcs?.dates]);
  const stcMonth = (value: string) => months.some((m) => m.value === value);
  const interactive = (Boolean(loadDate) && months.length > 0) || (Boolean(bcs?.load) && monthOptions.length > 0);
  const latest: RevenueCard = period === "ytd" ? stc : (mtd ?? { state: "unavailable", reason: "The month-to-date comp report has not been loaded yet. It arrives with the next comp report email." });

  /** Buff City Soap for a chosen month: the newest BCS import in that month that has this window, or a plain "none" (never another month's figure). */
  async function pickBcs(nextPeriod: Period, nextMonth: string) {
    if (!bcs || nextMonth === "") return;
    const window = nextPeriod === "ytd" ? "ytd" : "ptd";
    const monthLabel = new Date(`${nextMonth.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    const date = bcs.dates.find((d) => d.asOf.slice(0, 7) === nextMonth.slice(0, 7) && d.windows.includes(window))?.asOf;
    const none: BcsRevenueCard = { state: "unavailable", reason: `No BCS Daily Summary was imported for ${monthLabel}.` };
    if (!date || !bcs.load) return setBcsLoaded({ date: nextMonth, period: nextPeriod, card: none });
    const res = await bcs.load(date);
    setBcsLoaded({ date: nextMonth, period: nextPeriod, card: res.ok ? bcsRevenueCard(res.facts, window) : { state: "unavailable", reason: "The BCS figures for that month could not be loaded just now." } });
  }

  async function pick(nextPeriod: Period, nextMonth: string) {
    setPeriod(nextPeriod);
    setMonth(nextMonth);
    void pickBcs(nextPeriod, nextMonth);
    if (nextMonth === "" || !loadDate) return setStatus("idle");
    // A month with a BCS import but no STC comp report: STC says so, and nothing is loaded for it.
    if (!stcMonth(nextMonth)) {
      const monthLabel = monthOptions.find((m) => m.value === nextMonth)?.label ?? formatLongDate(nextMonth);
      setLoaded({ date: nextMonth, period: nextPeriod, card: { state: "unavailable", reason: `No comp report was received for ${monthLabel}.` } });
      return setStatus("idle");
    }
    setStatus("loading");
    const res = await loadDate(nextMonth);
    if (!res.ok) return setStatus("error");
    const sheet = nextPeriod === "ytd" ? res.sheets.ytd : res.sheets.rolling;
    const card: RevenueCard = sheet
      ? chainRevenue(sheet.rows, STC_SALON_CODES, nextPeriod)
      : { state: "unavailable", reason: `No ${nextPeriod === "ytd" ? "year-to-date" : "month-to-date"} comp report was received for ${formatLongDate(nextMonth)}.` };
    setLoaded({ date: nextMonth, period: nextPeriod, card });
    setStatus("idle");
  }

  const shown = month !== "" && loaded?.date === month && loaded.period === period && status !== "error" ? loaded.card : latest;
  const word = period === "ytd" ? "YTD" : "MTD";
  const bcsLatest = bcs ? (period === "ytd" ? bcs.ytd : bcs.ptd) : null;
  const bcsShown = bcsLatest && month !== "" && bcsLoaded?.date === month && bcsLoaded.period === period ? bcsLoaded.card : bcsLatest;

  return (
    <section aria-label={period === "ytd" ? "Year-to-date revenue" : "Month-to-date revenue"} className="flex flex-col gap-3" data-testid="revenue-cards">
      {interactive && (
        <div className="flex flex-wrap items-center gap-2.5" data-testid="revenue-period">
          <div role="group" aria-label="Revenue period" className="segmented inline-flex gap-1 rounded-full p-1">
            {(["ytd", "mtd"] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                onClick={() => pick(p, month)}
                className={cx("segment min-h-9 rounded-full px-4 text-sm font-semibold transition-[background-color,box-shadow,color]", period === p ? "segment-active bg-ink text-gold-head" : "text-ink hover:bg-white/70")}
              >
                {p === "ytd" ? "Year to date" : "Month to date"}
              </button>
            ))}
          </div>
          <ChipSelect label="Revenue month" value={month} options={[{ value: "", label: "Latest" }, ...monthOptions]} onChange={(m) => pick(period, m)} />
          {status === "loading" && <span role="status" className="text-sm text-muted">Loading…</span>}
          {status === "error" && <span role="status" className="text-sm font-semibold text-[#8a1c1c]">That month could not be loaded just now. Showing the latest.</span>}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4">
        <StcCard card={shown} synthetic={synthetic} word={word} />
        {bcsShown ? <BcsFiguresCard card={bcsShown} period={period} synthetic={bcs?.synthetic ?? false} /> : <BcsCard word={word} />}
      </div>
    </section>
  );
}

function Shell({ title, testId, asOf, children }: { title: string; testId: string; asOf?: string; children: ReactNode }) {
  return (
    <div className={cx(cardClass, "kpi-card flex flex-col gap-2.5 border-t-[3px] border-t-gold p-5")} data-testid={testId} role="group" aria-label={title}>
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="text-xs font-semibold tracking-[0.08em] text-muted uppercase">{title}</div>
        {asOf && <AsOf date={asOf} />}
      </div>
      {children}
    </div>
  );
}

export function StcCard({ card, synthetic, word = "YTD" }: { card: RevenueCard; synthetic: boolean; word?: string }) {
  if (card.state !== "ok") {
    return (
      <Shell title={`STC ${word} Revenue`} testId="stc-ytd-revenue">
        <div className="font-mono text-[22px] font-medium sm:text-[26px]">—</div>
        <p className="m-0 text-sm text-muted">{card.reason}</p>
      </Shell>
    );
  }
  const dir = directionOf(card.change);
  return (
    <Shell title={`STC ${word} Revenue`} testId="stc-ytd-revenue" asOf={card.periodEnd}>
      <div className="font-mono text-[26px] font-semibold tracking-tight sm:text-[30px] tabular-nums" data-testid="stc-ytd-value">
        {formatWholeDollars(card.current)}
      </div>
      <div className="flex flex-wrap items-center gap-2" data-testid="stc-ytd-change" data-direction={dir}>
        <DeltaChip dir={dir}>
          <span aria-hidden>{ARROW[dir]}</span>
          <span>{WORD[dir]}</span>
          <span className="tabular-nums">{formatDollarChange(card.change)}</span>
          <span className="tabular-nums">({formatPctChange(card.pct)})</span>
        </DeltaChip>
        <span className="text-xs text-muted">vs {card.priorYear}</span>
      </div>
      <p className="m-0 text-xs text-muted">
        {card.period === "mtd" ? "Month to date" : "Year to date"} through {formatLongDate(card.periodEnd)} · {card.priorYear}: {formatWholeDollars(card.prior)}
        <br />
        {card.stores === card.expected ? `All ${card.expected} stores` : `${card.stores} of ${card.expected} stores (those with both years)`} · from the Comp Report
        {synthetic && <strong className="block text-[#7a4a00]">Synthetic example figures: not real.</strong>}
      </p>
    </Shell>
  );
}

export function BcsCard({ word = "YTD" }: { word?: string }) {
  return (
    <Shell title={`BCS ${word} Revenue`} testId="bcs-ytd-revenue">
      <div className="text-[22px] font-semibold text-muted" data-testid="bcs-not-connected">
        Not connected yet
      </div>
      <p className="m-0 text-xs text-muted">Buff City Soap revenue is not connected to the Hub yet, so there is no figure to show.</p>
    </Shell>
  );
}

/**
 * Buff City Soap's in-store net sales for the seven stores, from the BCS Daily Summary: year to date, or period to date (BCS runs on
 * fiscal periods, so its "month to date" is the fiscal period to date, and the card says so). A missing 2025 figure reads "pending".
 */
export function BcsFiguresCard({ card, period, synthetic }: { card: BcsRevenueCard; period: Period; synthetic: boolean }) {
  const title = `BCS ${period === "ytd" ? "YTD" : "PTD"} Revenue`;
  if (card.state !== "ok") {
    return (
      <Shell title={title} testId="bcs-ytd-revenue">
        <div className="font-mono text-[22px] font-medium sm:text-[26px]">—</div>
        <p className="m-0 text-sm text-muted" data-testid="bcs-unavailable">{card.reason}</p>
      </Shell>
    );
  }
  const window = card.window === "ytd" ? "Year to date" : `Period to date${card.periodStart ? ` (from ${formatLongDate(card.periodStart)})` : ""}`;
  return (
    <Shell title={title} testId="bcs-ytd-revenue" asOf={card.periodEnd}>
      <div className="font-mono text-[26px] font-semibold tracking-tight sm:text-[30px] tabular-nums" data-testid="bcs-ytd-value">
        {formatWholeDollars(card.current)}
      </div>
      {card.change !== null ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="bcs-ytd-change" data-direction={directionOf(card.change)}>
          <DeltaChip dir={directionOf(card.change)}>
            <span aria-hidden>{ARROW[directionOf(card.change)]}</span>
            <span>{WORD[directionOf(card.change)]}</span>
            <span className="tabular-nums">{formatDollarChange(card.change)}</span>
            <span className="tabular-nums">({formatPctChange(card.pct)})</span>
          </DeltaChip>
          <span className="text-xs text-muted">vs {card.priorYear}</span>
        </div>
      ) : (
        <div className="text-sm font-semibold text-muted" data-testid="bcs-ytd-change" data-direction="pending">
          {card.priorYear} comparison pending
        </div>
      )}
      <p className="m-0 text-xs text-muted">
        {window} through {formatLongDate(card.periodEnd)} · {card.priorYear}: {card.prior === null ? "pending" : formatWholeDollars(card.prior)}
        <br />
        {card.prior === null ? (card.stores === card.expected ? `All ${card.expected} stores` : `${card.stores} of ${card.expected} stores`) : card.stores === card.expected ? `All ${card.expected} stores` : `${card.stores} of ${card.expected} stores (those with both years)`} · in-store net sales from the BCS Daily Summary
        {synthetic && <strong className="block text-[#7a4a00]">Synthetic example figures: not real.</strong>}
      </p>
    </Shell>
  );
}
