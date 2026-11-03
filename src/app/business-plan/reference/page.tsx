import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, Eyebrow } from "@/components/ui";
import { leadershipPlan } from "@/app/meetings/tracker/plan.server";
import { loadTracker, viewerCanEditTracker } from "@/lib/tracker/data.server";
import { ReferenceView } from "./ReferenceView";

export const metadata: Metadata = { title: "Business Plan Reference" };

export default function BusinessPlanReferencePage() {
  return (
    <>
      <header>
        <Eyebrow>BUSINESS PLAN</Eyebrow>
        <h1 className="m-0 mt-0.5 text-[26px] font-bold">Reference</h1>
      </header>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the reference…</p>}>
        <Body />
      </Suspense>
    </>
  );
}

/** Same rule as the Quarterly Tracker: the database decides who may read it; anyone else sees a plain message. */
async function Body() {
  await connection();
  const loaded = await loadTracker();
  if (!loaded.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">
          {loaded.reason === "forbidden"
            ? "The business plan reference is limited to the Leadership team. Ask a Leadership Hub admin if you need access."
            : loaded.reason === "not-configured"
              ? "Sign in to see the reference. It loads from the Leadership Hub database, which is not connected in this environment."
              : "The reference could not be loaded just now. Please try again in a minute."}
        </p>
      </Card>
    );
  }
  const [canEdit, plan] = await Promise.all([viewerCanEditTracker(), leadershipPlan()]);
  return <ReferenceView doc={loaded.loaded.doc as Record<string, unknown>} plan={plan} canEditPlan={canEdit} />;
}
