import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { businessDate } from "@/lib/meetings/dueStatus";
import { loadTracker, viewerCanEditTracker } from "@/lib/tracker/data.server";
import { importBusinessPlanAction, saveTrackerAction } from "./actions";
import { leadershipPlan } from "./plan.server";
import { TrackerNotice } from "./TrackerNotice";
import { TrackerView } from "./TrackerView";

export const metadata: Metadata = { title: "Quarterly Tracker" };

export default function TrackerPage() {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the tracker…</p>}>
      <Tracker />
    </Suspense>
  );
}

/**
 * The database decides who may read the tracker (the Leadership meeting's members and hub admins) and who may
 * save it (hub admins). Anyone else sees a plain message and no numbers.
 */
async function Tracker() {
  await connection();
  const loaded = await loadTracker();
  if (!loaded.ok) {
    return (
      <TrackerNotice>
        {loaded.reason === "forbidden"
          ? "The tracker is limited to the Leadership team. Ask a Leadership Hub admin if you need access."
          : loaded.reason === "not-configured"
            ? "Sign in to see the tracker. It loads from the Leadership Hub database, which is not connected in this environment."
            : "The tracker could not be loaded just now. Please try again in a minute."}
      </TrackerNotice>
    );
  }
  const [canEdit, plan] = await Promise.all([viewerCanEditTracker(), leadershipPlan()]);
  // Keyed by version: when newer data arrives from the server (a restore, a refresh), the screen starts from it.
  return <TrackerView key={loaded.loaded.version} initial={loaded.loaded} canEdit={canEdit} plan={plan} importCore={importBusinessPlanAction} save={saveTrackerAction} today={businessDate()} />;
}
