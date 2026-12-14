import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { chainRevenue, monthChoices, STC_SALON_CODES } from "@/lib/figures/comp";
import { loadFigures } from "@/lib/figures/data.server";
import { loadCompDateAction, loadSalesAction } from "./actions";
import { importBcsAction, loadBcsAction } from "./bcs-actions";
import { loadBcsFigures, viewerMayImportBcs } from "@/lib/bcs/data.server";
import { FinancialsView } from "./FinancialsView";

export const metadata: Metadata = { title: "Financials" };

export default function FinancialsPage() {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the financials…</p>}>
      <Financials />
    </Suspense>
  );
}

/** Real figures only for people who may read reporting; everyone else gets a plain message and no figures. */
async function Financials() {
  await connection();
  const [figures, bcs, canImportBcs] = await Promise.all([loadFigures(), loadBcsFigures(), viewerMayImportBcs()]);
  if (figures.state !== "ready") {
    return (
      <>
        <PageHeader eyebrow="FINANCIALS" title="Financials" />
        <Card>
          <p className="m-0 text-sm" data-testid="financials-unavailable">
            {figures.state === "hidden" ? "Financials are available to Leadership Hub administrators." : "The financials could not be loaded just now. Please try again in a minute."}
          </p>
        </Card>
      </>
    );
  }
  const stc = chainRevenue(figures.ytd?.rows ?? [], STC_SALON_CODES);
  const mtdCard = chainRevenue(figures.rolling?.rows ?? [], STC_SALON_CODES, "mtd");
  return <FinancialsView loadDate={loadCompDateAction} loadSales={loadSalesAction} loadBcs={loadBcsAction} importBcs={importBcsAction} data={{ bcs, canImportBcs, stc, mtdCard, months: monthChoices(figures.dates), synthetic: figures.synthetic, ytd: figures.ytd, rolling: figures.rolling, mtd: figures.mtd, descriptors: figures.descriptors, dates: figures.dates, descriptorsDate: figures.descriptorsDate }} />;
}
