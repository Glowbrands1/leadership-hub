"use client";

import { useState } from "react";
import { ChipSelect, cardClass, cx } from "./ui";
import { STC_SALON_CODES, chainRevenue, directionOf, formatDollarChange, formatPctChange, formatWholeDollars, type Direction, type RevenueCard } from "@/lib/figures/comp";
import type { DateSheets } from "@/lib/figures/data.server";
import { formatLongDate } from "@/lib/format";

/**
 * Where Buff City Soap's year-to-date revenue will come from. It is null on purpose: no revenue data is connected for Buff City Soap yet
 * (Ask Bubbles holds none), so its card says so instead of showing a number. Replace this one constant (and the card's text) when a
 * real source exists.
 */
export const BCS_REVENUE_SOURCE: null = null;

const ARROW: Record<Direction, string> = { up: "▲", down: "▼", flat: "■" };
const WORD: Record<Direction, string> = { up: "Up", down: "Down", flat: "No change" };
// Dark text on the cream background (AA); direction is always also an arrow and a word.
const TONE: Record<Direction, string> = { up: "text-[#1b5e2a]", down: "text-[#8a1c1c]", flat: "text-muted" };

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
}: {
  stc: RevenueCard;
  /** The latest month-to-date figure (from the newest month-to-date report), when there is one. */
  mtd?: RevenueCard;
  /** Months that have a comp report: value is the newest report date in the month. */
  months?: { value: string; label: string }[];
  loadDate?: LoadDateFn;
  synthetic?: boolean;
}) {
  const [period, setPeriod] = useState<Period>("ytd");
  const [month, setMonth] = useState("");
  const [loaded, setLoaded] = useState<{ date: string; period: Period; card: RevenueCard } | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");

  const interactive = Boolean(loadDate) && months.length > 0;
  const latest: RevenueCard = period === "ytd" ? stc : (mtd ?? { state: "unavailable", reason: "The month-to-date comp report has not been loaded yet. It arrives with the next comp report email." });

  async function pick(nextPeriod: Period, nextMonth: string) {
    setPeriod(nextPeriod);
    setMonth(nextMonth);
    if (nextMonth === "" || !loadDate) return setStatus("idle");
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

  return (
    <section aria-label={period === "ytd" ? "Year-to-date revenue" : "Month-to-date revenue"} className="flex flex-col gap-3" data-testid="revenue-cards">
      {interactive && (
        <div className="flex flex-wrap items-center gap-2" data-testid="revenue-period">
          <div role="group" aria-label="Revenue period" className="inline-flex gap-1 rounded-xl bg-white/60 p-1 ring-1 ring-line/60">
            {(["ytd", "mtd"] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                onClick={() => pick(p, month)}
                className={cx("min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors", period === p ? "bg-ink text-gold-head" : "text-ink hover:bg-white/70")}
              >
                {p === "ytd" ? "Year to date" : "Month to date"}
              </button>
            ))}
          </div>
          <ChipSelect label="Revenue month" value={month} options={[{ value: "", label: "Latest" }, ...months]} onChange={(m) => pick(period, m)} />
          {status === "loading" && <span role="status" className="text-sm text-muted">Loading…</span>}
          {status === "error" && <span role="status" className="text-sm font-semibold text-[#8a1c1c]">That month could not be loaded just now. Showing the latest.</span>}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4">
        <StcCard card={shown} synthetic={synthetic} word={word} />
        <BcsCard word={word} />
      </div>
    </section>
  );
}

function Shell({ title, testId, children }: { title: string; testId: string; children: React.ReactNode }) {
  return (
    <div className={cx(cardClass, "flex flex-col gap-2 border-t-[3px] border-t-gold p-4")} data-testid={testId} role="group" aria-label={title}>
      <div className="text-[13px] font-medium text-muted">{title}</div>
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
    <Shell title={`STC ${word} Revenue`} testId="stc-ytd-revenue">
      <div className="font-mono text-[22px] font-medium sm:text-[26px] tabular-nums" data-testid="stc-ytd-value">
        {formatWholeDollars(card.current)}
      </div>
      <div className={cx("flex flex-wrap items-baseline gap-x-2 text-sm font-semibold", TONE[dir])} data-testid="stc-ytd-change" data-direction={dir}>
        <span aria-hidden>{ARROW[dir]}</span>
        <span>{WORD[dir]}</span>
        <span className="tabular-nums">{formatDollarChange(card.change)}</span>
        <span className="tabular-nums">({formatPctChange(card.pct)})</span>
        <span className="font-normal text-muted">vs {card.priorYear}</span>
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
      <p className="m-0 text-xs text-muted">{BCS_REVENUE_SOURCE ?? "Buff City Soap revenue is not connected to the Hub yet, so there is no figure to show."}</p>
    </Shell>
  );
}
