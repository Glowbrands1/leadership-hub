import { cardClass, cx } from "./ui";
import { directionOf, formatDollarChange, formatPctChange, formatWholeDollars, type Direction, type RevenueCard } from "@/lib/figures/comp";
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

/** The two revenue cards at the top of Home and Financials: Sun Tan City from the Comp Report, Buff City Soap honestly not connected. */
export function RevenueCards({ stc, synthetic = false }: { stc: RevenueCard; synthetic?: boolean }) {
  return (
    <section aria-label="Year-to-date revenue" className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4" data-testid="revenue-cards">
      <StcCard card={stc} synthetic={synthetic} />
      <BcsCard />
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

export function StcCard({ card, synthetic }: { card: RevenueCard; synthetic: boolean }) {
  if (card.state !== "ok") {
    return (
      <Shell title="STC YTD Revenue" testId="stc-ytd-revenue">
        <div className="font-mono text-[26px] font-medium">—</div>
        <p className="m-0 text-sm text-muted">{card.reason}</p>
      </Shell>
    );
  }
  const dir = directionOf(card.change);
  return (
    <Shell title="STC YTD Revenue" testId="stc-ytd-revenue">
      <div className="font-mono text-[26px] font-medium tabular-nums" data-testid="stc-ytd-value">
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
        Year to date through {formatLongDate(card.periodEnd)} · {card.priorYear}: {formatWholeDollars(card.prior)}
        <br />
        {card.stores === card.expected ? `All ${card.expected} stores` : `${card.stores} of ${card.expected} stores (those with both years)`} · from the Comp Report
        {synthetic && <strong className="block text-[#7a4a00]">Synthetic example figures: not real.</strong>}
      </p>
    </Shell>
  );
}

export function BcsCard() {
  return (
    <Shell title="BCS YTD Revenue" testId="bcs-ytd-revenue">
      <div className="text-[22px] font-semibold text-muted" data-testid="bcs-not-connected">
        Not connected yet
      </div>
      <p className="m-0 text-xs text-muted">{BCS_REVENUE_SOURCE ?? "Buff City Soap revenue is not connected to the Hub yet, so there is no figure to show."}</p>
    </Shell>
  );
}
