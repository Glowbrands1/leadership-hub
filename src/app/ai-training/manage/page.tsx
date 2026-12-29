import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { loadCatalog, loadPages, loadReviewList } from "@/lib/ai-training/data.server";
import { periodsThrough, submissionPeriods } from "@/lib/ai-training/assignments";
import { hubToday, loadAssignmentTracker } from "@/lib/ai-training/assignments.server";
import { loadRemoteReviewList } from "@/lib/ai-training/remote.server";
import { ManageScreen } from "../_components/ManageScreen";
import { TrainingNotice } from "../_components/TrainingNotice";

export const metadata: Metadata = { title: "Manage AI Training" };

type Search = Promise<{ tab?: string | string[] }>;

export default function ManagePage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading…</p>}>
      <Manage searchParams={searchParams} />
    </Suspense>
  );
}

/** Editors only: the review list is the database's editor check (anyone else gets "forbidden" and sees a message). */
async function Manage({ searchParams }: { searchParams: Search }) {
  await connection();
  const [catalog, pages, submissions, remote, tracker] = await Promise.all([loadCatalog(), loadPages(), loadReviewList("all"), loadRemoteReviewList("all"), loadAssignmentTracker()]);
  if (!submissions.ok) return <TrainingNotice why={submissions.reason} title="Manage AI Training" />;
  if (!catalog.ok) return <TrainingNotice why={catalog.reason} title="Manage AI Training" />;
  const { tab } = await searchParams;
  return (
    <ManageScreen
      data={{
        catalog: catalog.value,
        pages: pages.ok ? pages.value : [],
        // The Hub's own and Ask Sunny's / Ask Bubbles' (read live from them), newest first.
        submissions: [...submissions.value, ...remote.submissions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        remoteProblems: remote.problems,
        // The period each piece of work counts for now, and the ones a reviewer can choose, newest first.
        periods: tracker.ok ? { options: [...periodsThrough(hubToday(), "half").reverse(), ...periodsThrough(hubToday(), "week").reverse()], current: submissionPeriods(tracker.value) } : undefined,
      }}
      initialTab={typeof tab === "string" ? tab : undefined}
    />
  );
}
