"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Button, ButtonLink, Card, ChipSelect, EmptyState, Field, PageHeader, PillTabs, cx, inputClass } from "@/components/ui";
import { groupTrackLessons } from "@/lib/ai-training/catalog";
import { periodKey, periodLabel, type AssignmentPeriod } from "@/lib/ai-training/assignments";
import { SUBMISSION_STATUS_LABEL, TRAINING_PAGE_KEYS, TRAINING_PAGE_LABEL, type SubmissionStatus, type TrainingCatalog, type TrainingPage, type TrainingSubmission } from "@/lib/ai-training/types";
import {
  addTrackAction,
  deleteLessonAction,
  moveLessonAction,
  reviewSubmissionAction,
  setSubmissionPeriodAction,
  saveModuleAction,
  savePageAction,
  setLessonStatusAction,
  type ActionResult,
} from "../actions";
import { ModuleTitle } from "./ModuleTitle";
import { StatusBadge, SubmissionBody, formatWhen } from "./SubmissionList";
import { TrainingMarkdown } from "./TrainingMarkdown";

export interface ManageData {
  catalog: TrainingCatalog;
  pages: TrainingPage[];
  submissions: TrainingSubmission[];
  /** An app (Ask Sunny / Ask Bubbles) whose submissions could not be read just now, in words. */
  remoteProblems?: string[];
  /** Assignment periods to choose from, and the one each submission (by id) counts for now; absent = not offered. */
  periods?: ReviewPeriods;
}

const APP_NAME = { sunny: "Ask Sunny", bubbles: "Ask Bubbles" } as const;

/** Runs a Server Function, shows its failure, and refreshes the page's data on success. */
function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function run<T>(work: () => Promise<ActionResult<T>>, after?: (value: T | undefined) => void) {
    setError(null);
    start(async () => {
      const result = await work();
      if (!result.ok) setError(result.message);
      else {
        after?.(result.value);
        router.refresh();
      }
    });
  }
  return { pending, error, run };
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p className="m-0 w-full text-sm font-semibold text-bronze-deep" role="alert">
      {error}
    </p>
  ) : null;
}

const smallButton = "min-h-9 px-3 text-[13px]";
type ReviewPeriods = { options: AssignmentPeriod[]; current: Record<string, AssignmentPeriod> };

type ManageTab = "lessons" | "pages" | "submissions";

/**
 * MANAGE AI TRAINING (editors): Lessons (tracks, modules, publish, order, delete), Pages (the announcement, policy and
 * best practices) and Submissions (review). Ask Sunny's screen without its Import tab: the Hub's lessons come from
 * editing here or from Ask Sunny / Ask Bubbles ("Also publish to Leadership Hub").
 */
export function ManageScreen({ data, initialTab }: { data: ManageData; initialTab?: string }) {
  const waiting = data.submissions.filter((s) => s.status === "pending").length;
  const [tab, setTab] = useState<ManageTab>(initialTab === "pages" || initialTab === "submissions" ? initialTab : "lessons");
  return (
    <>
      <Link href="/ai-training" className="inline-flex items-center gap-1 self-start text-xs font-semibold tracking-[0.14em] text-muted uppercase hover:text-ink">
        ← AI Training
      </Link>
      <PageHeader eyebrow="AI TRAINING" title="Manage AI Training" />
      <p className="m-0 -mt-2 max-w-3xl text-sm text-muted">
        Lessons, the program&apos;s pages, and submissions to review. Only AI Training editors see this screen. Lessons published from Ask Sunny or Ask Bubbles
        appear here too and can be edited like any other.
      </p>
      <PillTabs
        tabs={[
          { id: "lessons", label: "Lessons" },
          { id: "pages", label: "Pages" },
          { id: "submissions", label: `Submissions${waiting ? ` (${waiting} to review)` : ""}` },
        ]}
        value={tab}
        onChange={setTab}
        label="Manage sections"
        idPrefix="manage"
      />
      <div role="tabpanel" id={`manage-panel-${tab}`} aria-labelledby={`manage-tab-${tab}`} className="flex flex-col gap-5">
        {tab === "lessons" ? <LessonsTab catalog={data.catalog} /> : tab === "pages" ? <PagesTab pages={data.pages} /> : <SubmissionsTab submissions={data.submissions} problems={data.remoteProblems ?? []} periods={data.periods} />}
      </div>
    </>
  );
}

/* ── Lessons ────────────────────────────────────────────────────────────── */

function LessonsTab({ catalog }: { catalog: TrainingCatalog }) {
  const [trackId, setTrackId] = useState(catalog.tracks[0]?.id ?? "");
  const track = catalog.tracks.find((t) => t.id === trackId) ?? catalog.tracks[0];
  const groups = useMemo(() => (track ? groupTrackLessons(catalog, track.id) : []), [catalog, track]);
  const modules = catalog.modules.filter((m) => m.trackId === track?.id).sort((a, b) => a.sortOrder - b.sortOrder);
  const { pending, error, run } = useRun();

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        {catalog.tracks.length ? (
          <ChipSelect label="Track" value={track?.id ?? ""} onChange={setTrackId} options={catalog.tracks.map((t) => ({ value: t.id, label: t.title }))} />
        ) : (
          <p className="m-0 text-sm text-muted">No tracks yet. Add one, or publish lessons here from Ask Sunny or Ask Bubbles.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <AddTrack />
          {track ? (
            <ButtonLink href={`/ai-training/manage/lessons/new?track=${track.id}`} variant="primary">
              + New lesson
            </ButtonLink>
          ) : null}
        </div>
      </div>
      <ErrorLine error={error} />

      {track ? <Modules trackId={track.id} modules={modules} /> : null}

      {track ? (
        groups.length ? (
          groups.map((group) => (
            <section key={group.id} className="flex flex-col gap-2">
              <h3 className="m-0 text-base font-bold">
                {group.module ? <ModuleTitle title={group.module.title} /> : "Not in a module"}
                {group.module?.adminOnly ? <span className="ml-2 text-xs font-normal text-muted">(editors only)</span> : null}
              </h3>
              <Card className="divide-y divide-line/60 p-0">
                {group.lessons.map((lesson, i) => (
                  <div key={lesson.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <Link href={`/ai-training/${track.slug}/${lesson.slug}`} className="font-semibold break-words hover:underline">
                        {lesson.title}
                      </Link>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                        {lesson.weekNumber != null ? <span className="rounded-full bg-sunny px-2 py-0.5 font-bold text-bronze-deep">Lesson {lesson.weekNumber}</span> : null}
                        <span className={cx("rounded-full px-2 py-0.5 font-bold", lesson.status === "published" ? "bg-ok ring-1 ring-ink/10" : "bg-bad")}>
                          {lesson.status === "published" ? "Published" : "Draft"}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <Button variant="outline" className={smallButton} aria-label={`Move ${lesson.title} up`} disabled={pending || i === 0} onClick={() => run(() => moveLessonAction(lesson.id, "up"))}>
                        ↑
                      </Button>
                      <Button
                        variant="outline"
                        className={smallButton}
                        aria-label={`Move ${lesson.title} down`}
                        disabled={pending || i === group.lessons.length - 1}
                        onClick={() => run(() => moveLessonAction(lesson.id, "down"))}
                      >
                        ↓
                      </Button>
                      <Button
                        variant="outline"
                        className={smallButton}
                        disabled={pending}
                        onClick={() => run(() => setLessonStatusAction(lesson.id, lesson.status === "published" ? "draft" : "published"))}
                      >
                        {lesson.status === "published" ? "Unpublish" : "Publish"}
                      </Button>
                      <ButtonLink variant="outline" className={smallButton} href={`/ai-training/manage/lessons/${lesson.id}`}>
                        Edit
                      </ButtonLink>
                      <Button
                        variant="outline"
                        className={smallButton}
                        aria-label={`Delete ${lesson.title}`}
                        disabled={pending}
                        onClick={() => {
                          if (window.confirm(`Delete "${lesson.title}"? Submissions to it are kept but lose their link to the lesson.`)) run(() => deleteLessonAction(lesson.id));
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </Card>
            </section>
          ))
        ) : (
          <EmptyState>No lessons in this track yet. Add one with New lesson.</EmptyState>
        )
      ) : null}
    </>
  );
}

function AddTrack() {
  const [title, setTitle] = useState("");
  const [open, setOpen] = useState(false);
  const { pending, error, run } = useRun();
  if (!open) return <Button onClick={() => setOpen(true)}>+ Add track</Button>;
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => addTrackAction(title),
          () => {
            setTitle("");
            setOpen(false);
          },
        );
      }}
    >
      <input className={cx(inputClass, "w-64")} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Track name, e.g. Claude Training" aria-label="Track name" />
      <Button type="submit" variant="primary" disabled={pending || !title.trim()}>
        Add
      </Button>
      <Button variant="outline" onClick={() => setOpen(false)}>
        Cancel
      </Button>
      <ErrorLine error={error} />
    </form>
  );
}

function Modules({ trackId, modules }: { trackId: string; modules: TrainingCatalog["modules"] }) {
  const [title, setTitle] = useState("");
  const [adminOnly, setAdminOnly] = useState(false);
  const { pending, error, run } = useRun();
  return (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 text-base font-bold">Modules in this track</h3>
      <Card className="flex flex-col gap-3 p-4">
        {modules.length ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {modules.map((m) => (
              <ModuleRow key={m.id} module={m} />
            ))}
          </ul>
        ) : (
          <p className="m-0 text-sm text-muted">No modules. Lessons are listed by lesson number.</p>
        )}
        <form
          className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => saveModuleAction({ id: null, trackId, title, adminOnly }),
              () => {
                setTitle("");
                setAdminOnly(false);
              },
            );
          }}
        >
          <input className={cx(inputClass, "min-w-56 flex-1")} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New module, e.g. Module 4: Writing with AI" aria-label="New module name" />
          <label className="inline-flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={adminOnly} onChange={(e) => setAdminOnly(e.target.checked)} className="size-4 accent-bronze" />
            Editors only (archive)
          </label>
          <Button type="submit" disabled={pending || !title.trim()}>
            Add module
          </Button>
          <ErrorLine error={error} />
        </form>
      </Card>
    </section>
  );
}

function ModuleRow({ module }: { module: TrainingCatalog["modules"][number] }) {
  const [title, setTitle] = useState(module.title);
  const [adminOnly, setAdminOnly] = useState(module.adminOnly);
  const { pending, error, run } = useRun();
  const changed = title.trim() !== module.title || adminOnly !== module.adminOnly;
  return (
    <li>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveModuleAction({ id: module.id, trackId: module.trackId, title, adminOnly }));
        }}
      >
        <input className={cx(inputClass, "min-w-56 flex-1")} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Module name" />
        <label className="inline-flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={adminOnly} onChange={(e) => setAdminOnly(e.target.checked)} className="size-4 accent-bronze" />
          Editors only
        </label>
        <Button type="submit" variant="outline" disabled={pending || !changed}>
          Save
        </Button>
        <ErrorLine error={error} />
      </form>
    </li>
  );
}

/* ── Pages ──────────────────────────────────────────────────────────────── */

function PagesTab({ pages }: { pages: TrainingPage[] }) {
  const keys = [...TRAINING_PAGE_KEYS, ...pages.map((p) => p.key).filter((k) => !(TRAINING_PAGE_KEYS as readonly string[]).includes(k))];
  const [key, setKey] = useState<string>(keys[0]);
  const current = pages.find((p) => p.key === key);
  return (
    <>
      <div className="flex max-w-xl flex-col gap-1">
        <ChipSelect
          label="Page"
          value={key}
          onChange={setKey}
          options={keys.map((k) => ({ value: k, label: (TRAINING_PAGE_LABEL as Record<string, string>)[k] ?? pages.find((p) => p.key === k)?.title ?? k }))}
        />
        <p className="m-0 text-xs text-muted">The Announcement shows at the top of AI Training. The Welcome text is kept from the old app and is not shown.</p>
      </div>
      <PageEditor key={key} pageKey={key} page={current} />
    </>
  );
}

function PageEditor({ pageKey, page }: { pageKey: string; page: TrainingPage | undefined }) {
  const [title, setTitle] = useState(page?.title ?? (TRAINING_PAGE_LABEL as Record<string, string>)[pageKey] ?? pageKey);
  const [body, setBody] = useState(page?.bodyMd ?? "");
  const [saved, setSaved] = useState(false);
  const { pending, error, run } = useRun();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        run(
          () => savePageAction({ key: pageKey, title, bodyMd: body }),
          () => setSaved(true),
        );
      }}
    >
      <div className="max-w-md">
        <Field label="Title">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      </div>
      <MarkdownSplit value={body} onChange={setBody} label="Page content (Notion-style markdown)" />
      <ErrorLine error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving…" : "Save page"}
        </Button>
        {saved ? (
          <span role="status" className="text-sm text-muted">
            Saved.
          </span>
        ) : null}
      </div>
    </form>
  );
}

/** Markdown on the left, the rendered result on the right. */
export function MarkdownSplit({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Field label={label}>
        <textarea value={value} onChange={(e) => onChange(e.target.value)} className={cx(inputClass, "h-[60vh] py-2 font-mono text-xs leading-5")} spellCheck={false} />
      </Field>
      <div className="flex flex-col gap-1.5">
        <p className="m-0 text-[13px] font-semibold text-muted">Preview</p>
        <div className="h-[60vh] overflow-y-auto rounded-xl border border-white/70 bg-white/70 p-5 ring-1 ring-line/60">
          <TrainingMarkdown md={value} promptCopies />
        </div>
      </div>
    </div>
  );
}

/* ── Submissions ────────────────────────────────────────────────────────── */

function SubmissionsTab({ submissions, problems, periods }: { submissions: TrainingSubmission[]; problems: string[]; periods?: ReviewPeriods }) {
  const [filter, setFilter] = useState<SubmissionStatus | "all">("pending");
  const shown = submissions.filter((s) => filter === "all" || s.status === filter);
  return (
    <>
      <p className="m-0 max-w-3xl text-sm text-muted">
        Work submitted here, in Ask Sunny and in Ask Bubbles. A review is saved in the app the work was submitted in, so the person sees it there.
      </p>
      {problems.map((p) => (
        <p key={p} className="m-0 rounded-xl bg-cream p-3 text-sm font-semibold text-bronze-deep" role="alert">
          {p}
        </p>
      ))}
      <PillTabs
        tabs={[
          { id: "pending" as const, label: `To review (${submissions.filter((s) => s.status === "pending").length})` },
          { id: "changes_requested" as const, label: "Changes requested" },
          { id: "approved" as const, label: "Approved" },
          { id: "all" as const, label: "All" },
        ]}
        value={filter}
        onChange={setFilter}
        label="Show submissions"
      />
      {shown.length ? shown.map((s) => <ReviewCard key={`${s.source ?? "hub"}:${s.id}`} submission={s} periods={periods} />) : <EmptyState>Nothing here. No submissions match this filter.</EmptyState>}
    </>
  );
}

function ReviewCard({ submission, periods }: { submission: TrainingSubmission; periods?: ReviewPeriods }) {
  // Work from someone the tracker cannot match has no current period, so no choice is offered for it.
  const counted = periods?.current[submission.id];
  // Weeks for a weekly person, halves of a month for everyone else.
  const options = counted ? (periods?.options ?? []).filter((p) => "week" in p === "week" in counted) : [];
  const [chosen, setChosen] = useState<string | null>(null);
  const value = chosen ?? (counted ? periodKey(counted) : "");
  const period = options.find((p) => periodKey(p) === value);
  const [feedback, setFeedback] = useState(submission.feedback);
  const { pending, error, run } = useRun();
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-xs text-muted">
            {submission.userName || "Unknown"} · {formatWhen(submission.createdAt)}
            {submission.source ? (
              <span className="ml-2 rounded-full bg-cream px-2 py-0.5 font-semibold text-bronze-deep" data-testid="submission-app">
                {APP_NAME[submission.source]}
              </span>
            ) : null}
          </p>
          <p className="m-0 mt-0.5 font-semibold break-words">{submission.title}</p>
          {submission.lessonTitle ? (
            <p className="m-0 mt-0.5 text-sm text-muted">
              Lesson:{" "}
              {submission.lessonHref && submission.source ? (
                <a href={submission.lessonHref} target="_blank" rel="noreferrer" className="text-bronze-deep underline underline-offset-2">
                  {submission.lessonTitle} <span aria-hidden>↗</span>
                </a>
              ) : submission.lessonHref ? (
                <Link href={submission.lessonHref} className="text-bronze-deep underline underline-offset-2">
                  {submission.lessonTitle}
                </Link>
              ) : (
                submission.lessonTitle
              )}
            </p>
          ) : null}
        </div>
        <StatusBadge status={submission.status} />
      </div>
      <SubmissionBody submission={{ ...submission, feedback: "" }} />
      <div className="mt-4 flex flex-col gap-2 border-t border-line/60 pt-3">
        <Field label="Feedback">
          <textarea
            className={cx(inputClass, "py-2")}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            rows={3}
            maxLength={10000}
            placeholder="Optional for approval; say what to change when requesting changes."
          />
        </Field>
        {counted ? (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Counts for">
              <select className={inputClass} value={value} onChange={(e) => setChosen(e.target.value)}>
                {options.map((p) => (
                  <option key={periodKey(p)} value={periodKey(p)}>
                    {periodLabel(p)}
                  </option>
                ))}
              </select>
            </Field>
            {submission.status === "approved" && period && value !== periodKey(counted) ? (
              <Button variant="outline" disabled={pending} onClick={() => run(() => setSubmissionPeriodAction({ id: submission.id, source: submission.source, period }))}>
                Save period
              </Button>
            ) : null}
          </div>
        ) : null}
        <ErrorLine error={error} />
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={pending} onClick={() => run(() => reviewSubmissionAction({ id: submission.id, status: "approved", feedback, source: submission.source, ...(period ? { period } : {}) }))}>
            Approve
          </Button>
          <Button disabled={pending || !feedback.trim()} onClick={() => run(() => reviewSubmissionAction({ id: submission.id, status: "changes_requested", feedback, source: submission.source }))}>
            Request changes
          </Button>
          {submission.status !== "pending" ? (
            <Button variant="outline" disabled={pending} onClick={() => run(() => reviewSubmissionAction({ id: submission.id, status: "pending", feedback, source: submission.source }))}>
              Back to review
            </Button>
          ) : null}
        </div>
        {submission.reviewedByName && submission.reviewedAt ? (
          <p className="m-0 text-xs text-muted">
            Last reviewed by {submission.reviewedByName}, {formatWhen(submission.reviewedAt)} · {SUBMISSION_STATUS_LABEL[submission.status]}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
