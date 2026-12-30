import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { loadCatalog, loadMySubmissions, loadPages, loadReviewList } from "@/lib/ai-training/data.server";
import { hubToday, loadAssignmentTracker } from "@/lib/ai-training/assignments.server";
import { loadRemoteReviewList } from "@/lib/ai-training/remote.server";
import { TrainingHome } from "./_components/TrainingHome";
import { TrainingNotice } from "./_components/TrainingNotice";

export const metadata: Metadata = { title: "AI Training" };

export default function AiTrainingPage() {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading AI Training…</p>}>
      <Training />
    </Suspense>
  );
}

/** Everyone signed in reads it; the database decides what each person sees (drafts and the archive for editors only). */
async function Training() {
  await connection();
  const [catalog, pages, mine] = await Promise.all([loadCatalog(), loadPages(), loadMySubmissions()]);
  if (!catalog.ok) return <TrainingNotice why={catalog.reason} />;
  const page = (key: string) => (pages.ok ? (pages.value.find((p) => p.key === key) ?? null) : null);
  // Waiting work from the Hub and, through their review bridges, from Ask Sunny and Ask Bubbles.
  const [reviews, remote, tracker] = catalog.value.canEdit
    ? await Promise.all([loadReviewList("pending"), loadRemoteReviewList("pending"), loadAssignmentTracker()])
    : [null, null, null];
  // The Assignments tab (Pau, 15 Dec 2026): AI Training editors only; the database checks again.
  const assignments = !tracker
    ? null
    : tracker.ok
      ? { tracker: tracker.value, today: hubToday() }
      : tracker.reason === "forbidden"
        ? null
        : { problem: "The assignment tracker could not be loaded just now. If this is a new deployment, its database tables may not have been created yet." };
  return (
    <TrainingHome
      canEdit={catalog.value.canEdit}
      pendingReviews={(reviews?.ok ? reviews.value.length : 0) + (remote?.submissions.length ?? 0)}
      reviewProblems={remote?.problems ?? []}
      assignments={assignments}
      data={{
        catalog: catalog.value,
        policy: page("policy"),
        bestPractices: page("best_practices"),
        announcement: page("announcement"),
        mine: mine.ok ? mine.value : [],
      }}
    />
  );
}
