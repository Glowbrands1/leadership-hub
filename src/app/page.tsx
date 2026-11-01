import { connection } from "next/server";
import { Suspense } from "react";
import { HomeView } from "./_home/HomeView";
import { loadHomeReporting } from "@/lib/reporting/data.server";

/**
 * Home. The shell and the fallback are exactly today's Home (sample key numbers, dashes for what is not connected). Only when Reporting is
 * switched on (REPORTING_SHOW=on), the person may read it and a Sales Totals report has arrived does the streamed part replace Revenue
 * with the real month-to-date figure, add Tans and two table columns. Any other case renders the same HomeView with no figures.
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
  const reporting = await loadHomeReporting();
  return (
    <Suspense>
      <HomeView reporting={reporting} todayIso={reporting ? new Date().toISOString().slice(0, 10) : null} />
    </Suspense>
  );
}
