"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ButtonLink, Card, EmptyState, PageHeader, PillTabs, cx, inputClass } from "@/components/ui";
import { groupTrackLessons, trackCounts } from "@/lib/ai-training/catalog";
import { splitSections } from "@/lib/ai-training/markdown";
import type { AssignmentTracker } from "@/lib/ai-training/assignments";
import type { TrainingCatalog, TrainingPage, TrainingSubmission } from "@/lib/ai-training/types";
import { AssignmentTrackerPanel } from "./AssignmentTracker";
import { ModuleTitle } from "./ModuleTitle";
import { SubmissionList } from "./SubmissionList";
import { TrainingMarkdown } from "./TrainingMarkdown";

const TABS = ["training", "policy", "best-practices", "submissions", "assignments"] as const;
type Tab = (typeof TABS)[number];

export interface TrainingHomeData {
  catalog: TrainingCatalog;
  policy: TrainingPage | null;
  bestPractices: TrainingPage | null;
  announcement: TrainingPage | null;
  mine: TrainingSubmission[];
}

/** The Assignments tab (AI Training editors only, else absent): the tracker, or why it could not be read. */
export type TrainingAssignments = { tracker: AssignmentTracker; today: string } | { problem: string };

/**
 * AI TRAINING's landing page, as in Ask Sunny and Ask Bubbles: the announcement, then Training (track cards, search
 * and the lessons by module), AI Policy, Best Practices and My submissions. The tab, track and search live in the URL.
 */
export function TrainingHome({
  canEdit,
  data,
  pendingReviews = 0,
  reviewProblems = [],
  assignments = null,
}: {
  canEdit: boolean;
  data: TrainingHomeData;
  pendingReviews?: number;
  /** Apps whose submissions the count leaves out, in words (Pau, 28 Dec 2026: the count read 1 when there were 3). */
  reviewProblems?: string[];
  assignments?: TrainingAssignments | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const asked = params.get("tab") ?? "";
  const tab: Tab = (TABS as readonly string[]).includes(asked) && (asked !== "assignments" || assignments) ? (asked as Tab) : "training";

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  const tabs = [
    { id: "training" as const, label: "Training" },
    { id: "policy" as const, label: "AI Policy" },
    { id: "best-practices" as const, label: "Best Practices" },
    { id: "submissions" as const, label: `My submissions${data.mine.length ? ` (${data.mine.length})` : ""}` },
    // Pau, 15 Dec 2026 ("add it"): the AI assignment tracker Ask Sunny and Ask Bubbles have, for AI Training editors.
    ...(assignments ? [{ id: "assignments" as const, label: "Assignments" }] : []),
  ];

  return (
    <>
      <PageHeader eyebrow="LEADERSHIP HUB" title="AI Training">
        {canEdit ? (
          <ButtonLink href="/ai-training/manage" variant="secondary">
            Manage training{pendingReviews ? ` · ${pendingReviews} to review` : ""}
          </ButtonLink>
        ) : null}
      </PageHeader>
      {canEdit && reviewProblems.length ? (
        <div role="alert" className="rounded-xl bg-cream p-3 text-sm font-semibold text-bronze-deep">
          <p className="m-0">The number to review may be too low.</p>
          {reviewProblems.map((p) => (
            <p key={p} className="m-0 mt-1 font-normal">
              {p}
            </p>
          ))}
        </div>
      ) : null}
      <p className="m-0 -mt-2 max-w-3xl text-sm text-muted">
        Short lessons for putting AI to real use in your everyday work. Read a lesson, try it, then submit what you made.
      </p>

      {data.announcement?.bodyMd.trim() ? (
        <Card>
          <TrainingMarkdown md={data.announcement.bodyMd} />
        </Card>
      ) : null}

      <PillTabs tabs={tabs} value={tab} onChange={(value) => setParam("tab", value === "training" ? null : value)} label="AI Training sections" idPrefix="training" />
      <div role="tabpanel" id={`training-panel-${tab}`} aria-labelledby={`training-tab-${tab}`} className="flex flex-col gap-4">
        {tab === "training" ? (
          <Catalog
            catalog={data.catalog}
            trackSlug={params.get("track")}
            query={params.get("q") ?? ""}
            onTrack={(slug) => setParam("track", slug)}
            onQuery={(q) => setParam("q", q || null)}
            canEdit={canEdit}
          />
        ) : tab === "policy" ? (
          <ContentPage page={data.policy} empty="The AI Access & Use Policy has not been added yet." />
        ) : tab === "best-practices" ? (
          <BestPractices page={data.bestPractices} />
        ) : tab === "assignments" && assignments ? (
          "problem" in assignments ? (
            <EmptyState>{assignments.problem}</EmptyState>
          ) : (
            <AssignmentTrackerPanel tracker={assignments.tracker} today={assignments.today} />
          )
        ) : data.mine.length ? (
          <SubmissionList submissions={data.mine} showLesson />
        ) : (
          <EmptyState>No submissions yet. Open a lesson, try it out, and press Submit to share what you made.</EmptyState>
        )}
      </div>
    </>
  );
}

function Catalog({
  catalog,
  trackSlug,
  query,
  onTrack,
  onQuery,
  canEdit,
}: {
  catalog: TrainingCatalog;
  trackSlug: string | null;
  query: string;
  onTrack: (slug: string) => void;
  onQuery: (q: string) => void;
  canEdit: boolean;
}) {
  const track = catalog.tracks.find((t) => t.slug === trackSlug) ?? catalog.tracks[0];
  const groups = useMemo(() => (track ? groupTrackLessons(catalog, track.id, query) : []), [catalog, track, query]);
  const total = groups.reduce((n, g) => n + g.lessons.length, 0);

  if (!catalog.tracks.length) {
    return (
      <EmptyState>
        {canEdit
          ? "No lessons yet. Add a track and lessons from Manage training, or publish them here from Ask Sunny or Ask Bubbles (tick “Also publish to Leadership Hub” when you save a lesson there)."
          : "No lessons yet. Lessons will appear here as soon as they are published."}
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Training track">
        {catalog.tracks.map((t) => {
          const selected = t.id === track?.id;
          const counts = trackCounts(catalog, t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onTrack(t.slug)}
              className={cx(
                "glass glass-hover flex flex-col p-5 text-left ring-2 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze",
                selected ? "ring-gold" : "ring-transparent",
              )}
            >
              <span className="mb-2 flex items-center justify-between gap-3">
                <span aria-hidden className="grid size-9 place-items-center rounded-full bg-ink text-sm font-bold text-gold-head">
                  {t.title.trim().charAt(0).toUpperCase() || "A"}
                </span>
                <span className="text-xs font-semibold text-muted">{selected ? "Viewing" : "View"}</span>
              </span>
              <span className="text-lg font-bold tracking-tight">{t.title}</span>
              <span className="mt-1 text-xs text-muted">
                {counts.modules} {counts.modules === 1 ? "module" : "modules"} · {counts.lessons} published {counts.lessons === 1 ? "lesson" : "lessons"}
              </span>
            </button>
          );
        })}
      </div>

      <input
        type="search"
        defaultValue={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder="Search lessons by title or topic"
        aria-label="Search lessons"
        className={inputClass}
      />
      <p className="m-0 text-xs text-muted">
        {total} {total === 1 ? "lesson" : "lessons"}
      </p>

      {total === 0 ? (
        <EmptyState>{query ? `No lessons match “${query}”. Try a different word, or clear the search.` : "No lessons published yet in this track."}</EmptyState>
      ) : (
        <div className="flex flex-col gap-7">
          {groups.map((group) => (
            <section key={group.id} className="flex flex-col gap-3">
              {group.module ? (
                <h2 className="m-0 text-lg font-bold tracking-tight">
                  <ModuleTitle title={group.module.title} />
                  {group.module.adminOnly ? <span className="ml-2 text-xs font-normal text-muted">(editors only)</span> : null}
                </h2>
              ) : null}
              <div className="grid gap-3 md:grid-cols-2">
                {group.lessons.map((lesson) => (
                  <Link
                    key={lesson.id}
                    href={`/ai-training/${track!.slug}/${lesson.slug}`}
                    className="glass glass-hover group flex h-full flex-col p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze"
                  >
                    <span className="text-[17px] font-semibold break-words">{lesson.title}</span>
                    {lesson.summary ? <span className="mt-1 line-clamp-2 text-sm text-muted">{lesson.summary}</span> : null}
                    <span className="mt-auto flex items-center justify-between gap-3 pt-3">
                      <span className="flex flex-wrap gap-1.5">
                        {lesson.weekNumber != null ? <span className="rounded-full bg-sunny px-2.5 py-0.5 text-xs font-bold text-bronze-deep ring-1 ring-gold/40">Lesson {lesson.weekNumber}</span> : null}
                        {lesson.status !== "published" ? <span className="rounded-full bg-bad px-2.5 py-0.5 text-xs font-bold">Draft</span> : null}
                      </span>
                      <span aria-hidden className="opacity-40 transition group-hover:translate-x-0.5 group-hover:opacity-100">
                        →
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function ContentPage({ page, empty }: { page: TrainingPage | null; empty: string }) {
  if (!page?.bodyMd.trim()) return <EmptyState>{empty || "Nothing here yet."}</EmptyState>;
  return (
    <Card className="p-6 sm:p-8">
      <TrainingMarkdown md={page.bodyMd} />
    </Card>
  );
}

/** Best Practices splits into a tab per "## " section, as in Ask Sunny. */
function BestPractices({ page }: { page: TrainingPage | null }) {
  const md = page?.bodyMd ?? "";
  const { intro, sections } = useMemo(() => splitSections(md), [md]);
  const [open, setOpen] = useState("0");
  if (!md.trim()) return <EmptyState>Best practices will appear here once they are written.</EmptyState>;
  if (sections.length < 2) return <ContentPage page={page} empty="" />;
  const current = sections[Number(open)] ?? sections[0];
  return (
    <Card className="flex flex-col gap-4 p-6 sm:p-8">
      {intro.trim() ? <TrainingMarkdown md={intro} /> : null}
      <PillTabs tabs={sections.map((s, i) => ({ id: String(i), label: s.title }))} value={open} onChange={setOpen} label="Best practice topics" idPrefix="practice" />
      <div role="tabpanel" id={`practice-panel-${open}`} aria-labelledby={`practice-tab-${open}`}>
        <TrainingMarkdown md={current.body} promptCopies />
      </div>
    </Card>
  );
}
