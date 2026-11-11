import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { businessDate } from "@/lib/meetings/dueStatus";
import { getTrackerVersion, loadTracker, viewerCanEditTracker } from "@/lib/tracker/data.server";
import { restoreTrackerAction } from "../../actions";
import { TrackerView } from "../../TrackerView";
import { RestoreTrackerButton } from "./RestoreTrackerButton";
import { leadershipPlan } from "../../plan.server";

export const metadata: Metadata = { title: "Tracker version" };

/** One sample param so the page shell can be prepared ahead (as the meeting history does); each version loads per request. */
export function generateStaticParams() {
  return [{ version: "1" }];
}

export default function TrackerVersionPage({ params }: { params: Promise<{ version: string }> }) {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the version…</p>}>
      <Version params={params} />
    </Suspense>
  );
}

/** One old version, read-only, with Restore for hub admins. */
async function Version({ params }: { params: Promise<{ version: string }> }) {
  await connection();
  const raw = (await params).version;
  if (!/^\d{1,9}$/.test(raw)) notFound();
  const version = Number(raw);
  const [current, old] = await Promise.all([loadTracker(), getTrackerVersion(version)]);
  if (!current.ok || !old.ok) {
    const forbidden = (!current.ok && current.reason === "forbidden") || (!old.ok && old.reason === "forbidden");
    return (
      <Card>
        <p className="m-0 text-sm">{forbidden ? "The tracker is limited to the Leadership team." : "This version could not be loaded just now. Please try again in a minute."}</p>
      </Card>
    );
  }
  if (!old.doc) notFound();
  const [canEdit, plan] = await Promise.all([viewerCanEditTracker(), leadershipPlan()]);
  const isCurrent = version === current.loaded.version;
  return (
    <div className="flex flex-col gap-4">
      <div role="note" data-testid="tracker-history-banner" className="flex flex-wrap items-center gap-3 rounded-[10px] border border-warn bg-warn/30 p-4 text-sm">
        <span className="min-w-0 flex-1">
          <b>You are looking at version {version}{isCurrent ? " (the current one)" : ""}.</b> Nothing here can be changed.
        </span>
        <Link href="/meetings/tracker/history" className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-bronze-deep hover:underline">
          Back to history
        </Link>
        {canEdit && !isCurrent && <RestoreTrackerButton version={version} currentVersion={current.loaded.version} restore={restoreTrackerAction} />}
      </div>
      <TrackerView initial={{ version, updatedAt: null, doc: old.doc }} canEdit={false} plan={plan} today={businessDate()} readOnly />
    </div>
  );
}
