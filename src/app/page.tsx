import { connection } from "next/server";
import { Suspense } from "react";
import { HomeView } from "./_home/HomeView";
import { loadCompDateAction } from "@/app/financials/actions";
import { chainRevenue, monthChoices, STC_SALON_CODES } from "@/lib/figures/comp";
import { loadFigures, loadLeaseDates } from "@/lib/figures/data.server";
import { loadBcsFigures } from "@/lib/bcs/data.server";
import { bcsRevenueCard } from "@/lib/bcs/figures";
import { loadBcsAction } from "@/app/financials/bcs-actions";
import { businessDate } from "@/lib/meetings/dueStatus";
import { centralMinutes, centralToday, nextL10 } from "@/lib/next-l10";
import { loadHomeReporting } from "@/lib/reporting/data.server";

/**
 * Home. The shell and the fallback show the locations table with no figures. The streamed part adds the two year-to-date revenue cards (people who may
 * read reporting only), the lease expiration flags (people who may read Salon Details only) and, when Reporting is switched on (REPORTING_SHOW=on) and a
 * Sales Totals report has arrived, the two month-to-date columns.
 */
export default function HomePage() {
  return (
    <Suspense fallback={<Suspense><HomeView /></Suspense>}>
      <HomeWithReporting />
    </Suspense>
  );
}

async function HomeWithReporting() {
  await connection();
  const [reporting, figures, leases, bcs] = await Promise.all([loadHomeReporting(), loadFigures({ sheets: ["ytd", "rolling"], descriptors: false }), loadLeaseDates(), loadBcsFigures()]);
  // The year-to-date revenue cards exist only for people who may read reporting; for everyone else Home simply has no cards.
  const cards =
    figures.state === "hidden"
      ? null
      : { stc: figures.state === "ready" ? chainRevenue(figures.ytd?.rows ?? [], STC_SALON_CODES) : ({ state: "unavailable", reason: "The figures could not be loaded just now." } as const), synthetic: figures.state === "ready" && figures.synthetic, mtd: figures.state === "ready" ? chainRevenue(figures.rolling?.rows ?? [], STC_SALON_CODES, "mtd") : undefined, months: figures.state === "ready" ? monthChoices(figures.dates) : [], loadDate: loadCompDateAction, bcs: bcs.ok ? { ytd: bcsRevenueCard(bcs.facts, "ytd"), ptd: bcsRevenueCard(bcs.facts, "ptd"), dates: bcs.dates, load: loadBcsAction, synthetic: bcs.synthetic } : undefined };
  return (
    <Suspense>
      <HomeView reporting={reporting} todayIso={businessDate()} nextL10={nextL10(centralToday(), centralMinutes())} figures={cards} leases={leases} />
    </Suspense>
  );
}
