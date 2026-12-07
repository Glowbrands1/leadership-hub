"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { Button, ButtonLink, Card, EmptyState, Field, Modal, cx, inputClass } from "@/components/ui";
import type { LessonNav } from "@/lib/ai-training/catalog";
import { lessonDisplayTitle, lessonLayout, type LessonLayout } from "@/lib/ai-training/lesson-layout";
import { splitModuleTitle } from "@/lib/ai-training/markdown";
import { SUBMISSION_STATUS_LABEL, type TrainingLesson, type TrainingModule, type TrainingSubmission, type TrainingTrack } from "@/lib/ai-training/types";
import { submitLessonResponseAction } from "../actions";
import { AttachFiles } from "./SubmissionFiles";
import { SubmissionList } from "./SubmissionList";
import type { SubmissionFile } from "@/lib/ai-training/files";
import { TrainingBlocks, TrainingMarkdown, TrainingRich } from "./TrainingMarkdown";

export type LessonViewData = { lesson: TrainingLesson; track: TrainingTrack; module: TrainingModule | null };

const pill = "inline-flex items-center rounded-full bg-sunny px-2.5 py-0.5 text-xs font-bold text-bronze-deep ring-1 ring-gold/40";
const tile = "rounded-2xl border border-white/70 bg-white/75 p-5 shadow-[0_8px_24px_-16px_rgb(10_10_10/0.35)] sm:p-6";

/**
 * ONE LESSON, IN FOUR BLOCKS: Objective, Learn, Practice, Submit, as in Ask Sunny and Ask Bubbles (their
 * lesson-screen.tsx). Each block has its own label chip and colour, the same on every lesson, and a sticky bar shows
 * which one you are in. The lesson's own text is unchanged: `lessonLayout` only sorts it into the blocks. A lesson it
 * cannot sort (the archive) is drawn as one card.
 */
export function LessonScreen({ view, mine, nav = null, canEdit }: { view: LessonViewData | null; mine: TrainingSubmission[]; nav?: LessonNav | null; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const back = view ? `/ai-training?track=${view.track.slug}` : "/ai-training";
  const layout = useMemo(() => (view ? lessonLayout(view.lesson.bodyMd) : null), [view]);

  return (
    <div className="flex w-full max-w-[1000px] flex-col">
      <Link href={back} className="mb-5 inline-flex items-center gap-1 self-start text-xs font-semibold tracking-[0.14em] text-muted uppercase hover:text-ink">
        ← All training
      </Link>

      {!view ? (
        <EmptyState action={<ButtonLink href="/ai-training">Back to AI Training</ButtonLink>}>Lesson not found. It may have been unpublished or moved.</EmptyState>
      ) : (
        <>
          <LessonHeader view={view} nav={nav} lede={layout?.lede ?? null} canEdit={canEdit} />

          {sent ? (
            <p role="status" className="glass m-0 mt-6 px-4 py-3 text-sm font-semibold">
              Thanks, your submission was sent for review. You can see it below and under My submissions.
            </p>
          ) : null}

          {layout ? (
            <LessonBlocks layout={layout} mine={mine} onSubmit={() => setOpen(true)} />
          ) : (
            <>
              <Card className="mt-6 p-6 sm:p-8">
                <TrainingMarkdown md={view.lesson.bodyMd} promptCopies />
              </Card>
              <SubmitBlock layout={null} mine={mine} onSubmit={() => setOpen(true)} />
            </>
          )}

          {mine.length ? (
            <section className="mt-10" aria-labelledby="lesson-mine">
              <h2 id="lesson-mine" className="m-0 mb-4 text-xl font-bold tracking-tight">
                Your submissions
              </h2>
              <SubmissionList submissions={mine} />
            </section>
          ) : null}

          {nav && (nav.prev || nav.next) ? <PrevNext nav={nav} /> : null}

          <SubmitDialog
            open={open}
            onClose={() => setOpen(false)}
            lesson={view.lesson}
            onSent={() => {
              setOpen(false);
              setSent(true);
            }}
          />
        </>
      )}
    </div>
  );
}

function LessonHeader({ view, nav, lede, canEdit }: { view: LessonViewData; nav: LessonNav | null; lede: LessonLayout["lede"]; canEdit: boolean }) {
  const moduleSplit = view.module ? splitModuleTitle(view.module.title) : null;
  const lessonLabel = nav ? `Lesson ${nav.position} of ${nav.total}` : view.lesson.weekNumber != null ? `Lesson ${view.lesson.weekNumber}` : null;
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-muted">
          <span className="font-semibold tracking-[0.14em] uppercase">{view.track.title}</span>
          {view.module ? <span className={pill}>{moduleSplit ? `${moduleSplit.label} · ${moduleSplit.rest}` : view.module.title}</span> : null}
          {lessonLabel ? <span className={pill}>{lessonLabel}</span> : null}
          {view.lesson.status !== "published" ? <span className="rounded-full bg-bad px-2.5 py-0.5 text-xs font-bold text-ink">Draft</span> : null}
        </div>
        <h1 className="m-0 mt-3 text-[30px] leading-tight font-bold tracking-tight break-words sm:text-[40px]">{lessonDisplayTitle(view.lesson.title)}</h1>
        {lede ? (
          <p className="m-0 mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">
            <TrainingRich runs={lede} />
          </p>
        ) : view.lesson.summary ? (
          <p className="m-0 mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">{view.lesson.summary}</p>
        ) : null}
      </div>
      {canEdit ? (
        <ButtonLink href={`/ai-training/manage/lessons/${view.lesson.id}`} className="shrink-0">
          Edit
        </ButtonLink>
      ) : null}
    </header>
  );
}

/* ── The four blocks ────────────────────────────────────────────────────── */

type BlockKey = "objective" | "learn" | "practice" | "submit";
const BLOCK_LABEL: Record<BlockKey, string> = { objective: "Objective", learn: "Learn", practice: "Practice", submit: "Submit" };
const blockId = (key: BlockKey) => `lesson-${key}`;

/** The label chip each block starts with. Submit's is gold on its ink block. */
function BlockChip({ children, tone = "dark" }: { children: ReactNode; tone?: "dark" | "gold" }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-2.5 py-1 text-[10px] leading-none font-extrabold tracking-[0.14em] uppercase",
        tone === "dark" ? "bg-ink text-gold-head" : "bg-gold text-ink",
      )}
    >
      {children}
    </span>
  );
}

function LessonBlocks({ layout, mine, onSubmit }: { layout: LessonLayout; mine: TrainingSubmission[]; onSubmit: () => void }) {
  const hasLearn = layout.learn.length > 0 || layout.why.length > 0 || layout.introRest.length > 0;
  const keys: BlockKey[] = hasLearn ? ["objective", "learn", "practice", "submit"] : ["objective", "practice", "submit"];
  const { active, stepsReached } = useScrollPosition(keys, layout.practice.steps.length);

  return (
    <>
      <SectionBar keys={keys} active={active} onSubmit={onSubmit} />

      <section id={blockId("objective")} aria-label="Objective" className="mt-6 scroll-mt-28 rounded-3xl bg-sunny p-5 ring-1 ring-gold/30 sm:p-8">
        <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 flex-1">
            <BlockChip>Objective</BlockChip>
            <TrainingBlocks blocks={layout.objective} className="training-objective training-tight mt-3" />
          </div>
          <div className="flex shrink-0 gap-3">
            {layout.minutes != null ? <Tile label="Time" value={`${layout.minutes} min`} /> : null}
            <Tile label="Submission" value="1 required" />
          </div>
        </div>
        <TrainingBlocks blocks={layout.notices} className="training-tight mt-4" />
      </section>

      {hasLearn ? <LearnBlock layout={layout} /> : null}

      <section id={blockId("practice")} aria-labelledby="lesson-practice-title" className="mt-10 scroll-mt-28">
        <div className="flex items-center justify-between gap-3">
          <BlockChip>Practice</BlockChip>
          {layout.practice.steps.length ? (
            <div className="flex items-center gap-2 text-xs font-medium text-muted">
              <span>
                {layout.practice.steps.length} {layout.practice.steps.length === 1 ? "step" : "steps"}
              </span>
              <span aria-hidden className="flex gap-1">
                {layout.practice.steps.map((_, i) => (
                  <span key={i} className={cx("h-1 w-5 rounded-full", i < Math.max(1, stepsReached) ? "bg-gold" : "bg-line")} />
                ))}
              </span>
            </div>
          ) : null}
        </div>
        <h2 id="lesson-practice-title" className="m-0 mt-3 text-2xl font-bold tracking-tight sm:text-[28px]">
          This lesson&apos;s assignment
        </h2>
        {layout.practice.intro.length ? (
          layout.practice.steps.length ? (
            <TrainingBlocks blocks={layout.practice.intro} practice={layout.practiceIds} className="training-tight mt-3" />
          ) : (
            // No numbered steps: the assignment is one card.
            <div className={cx(tile, "mt-5")}>
              <TrainingBlocks blocks={layout.practice.intro} practice={layout.practiceIds} className="training-tight" />
            </div>
          )
        ) : null}
        {layout.practice.steps.length ? (
          <ol className="m-0 mt-5 flex list-none flex-col gap-4 p-0" aria-label="Steps">
            {layout.practice.steps.map((step, i) => {
              const last = i === layout.practice.steps.length - 1;
              return (
                <li key={i} id={`lesson-step-${i + 1}`} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-3 sm:grid-cols-[3rem_minmax(0,1fr)] sm:gap-4">
                  <div className="relative flex justify-center pt-4">
                    <span aria-hidden className="relative z-10 flex size-9 items-center justify-center rounded-full bg-gold text-base font-extrabold text-ink sm:size-10">
                      {step.number}
                    </span>
                    {!last ? <span aria-hidden className="absolute top-4 -bottom-4 left-1/2 w-0.5 -translate-x-1/2 bg-gold" /> : null}
                  </div>
                  <div className={cx(tile, "min-w-0")}>
                    <h3 className="m-0 text-lg font-bold">
                      <span className="sr-only">
                        {step.word} {step.number}:{" "}
                      </span>
                      <TrainingRich runs={step.title} />
                    </h3>
                    <TrainingBlocks blocks={step.blocks} practice={layout.practiceIds} className="training-tight mt-2" />
                  </div>
                </li>
              );
            })}
          </ol>
        ) : null}
        {layout.practice.after.length ? (
          // After numbered steps, the card sits in the steps' column (past the number rail), lined up with the step cards.
          <div data-testid="lesson-practice-after" className={cx(tile, layout.practice.steps.length ? "mt-4 ml-12 sm:ml-16" : "mt-5")}>
            <TrainingBlocks blocks={layout.practice.after} practice={layout.practiceIds} className="training-tight" />
          </div>
        ) : null}
      </section>

      <SubmitBlock layout={layout} mine={mine} onSubmit={onSubmit} />

      {layout.tail.length ? <TrainingBlocks blocks={layout.tail} className="training-tight mt-8" /> : null}
    </>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/80 px-4 py-3 shadow-[0_6px_18px_-12px_rgb(10_10_10/0.35)]">
      <div className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">{label}</div>
      <div className="mt-0.5 text-lg font-extrabold whitespace-nowrap">{value}</div>
    </div>
  );
}

function LearnBlock({ layout }: { layout: LessonLayout }) {
  const why = [...layout.introRest, ...layout.why];
  const hasWatch = layout.learn.length > 0;
  const video = layout.learnHref ? /youtu\.?be|vimeo|loom|skilljar|wistia/i.test(layout.learnHref) || /\bwatch\b/i.test(textOfLearn(layout)) : false;
  return (
    <section id={blockId("learn")} aria-label="Learn" className="mt-6 scroll-mt-28 rounded-3xl bg-spa p-5 ring-1 ring-line/60 sm:p-8">
      <BlockChip>Learn</BlockChip>
      <div className={cx("mt-4 grid gap-4", hasWatch && why.length ? "md:grid-cols-2" : "")}>
        {hasWatch ? (
          <div className={cx(tile, "min-w-0")}>
            <h2 className="m-0 text-base font-bold">{layout.learnHref ? "Watch first" : "Read first"}</h2>
            <TrainingBlocks blocks={layout.learn} className="training-tight mt-2 text-sm" />
            {layout.learnHref ? (
              <a
                href={layout.learnHref}
                target="_blank"
                rel="noreferrer"
                className="mt-4 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-bronze px-[18px] text-sm font-semibold text-white hover:bg-bronze-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze"
              >
                {video ? "Open video" : "Open link"} <span aria-hidden>↗</span>
              </a>
            ) : null}
          </div>
        ) : null}
        {why.length ? (
          <div className={cx(tile, "min-w-0")}>
            <h2 className="m-0 text-base font-bold">Why this matters</h2>
            <TrainingBlocks blocks={why} className="training-tight mt-2 text-sm" />
          </div>
        ) : null}
      </div>
    </section>
  );
}

function textOfLearn(layout: LessonLayout): string {
  return layout.learn.map((b) => (b.text ?? []).map((r) => r.text).join("")).join(" ");
}

function SubmitBlock({ layout, mine, onSubmit }: { layout: LessonLayout | null; mine: TrainingSubmission[]; onSubmit: () => void }) {
  const submit = layout?.submit;
  const latest = mine[0];
  return (
    <section id={blockId("submit")} aria-labelledby="lesson-submit-title" className="mt-10 scroll-mt-28 rounded-3xl bg-ink p-5 text-paper sm:p-8">
      <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 flex-1">
          <BlockChip tone="gold">Submit</BlockChip>
          <h2 id="lesson-submit-title" className="m-0 mt-3 text-2xl font-bold tracking-tight text-gold-head sm:text-[28px]">
            Required submission
          </h2>
          {submit ? (
            <>
              <TrainingBlocks blocks={submit.intro} className="training-prose-dark training-tight mt-2" />
              {submit.checklist.length ? (
                <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0" aria-label="What to submit">
                  {submit.checklist.map((item) => (
                    <li key={item.id} className="flex items-start gap-3">
                      <span aria-hidden className="mt-1 size-4 shrink-0 rounded-[5px] border-2 border-gold" />
                      <div className="min-w-0 text-[15px] leading-relaxed text-paper">
                        <TrainingRich runs={item.text ?? []} />
                        {item.children ? <TrainingBlocks blocks={item.children} className="training-prose-dark training-tight" /> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
              <TrainingBlocks blocks={submit.after} className="training-prose-dark training-tight mt-3" />
            </>
          ) : (
            <p className="m-0 mt-2 text-[15px] text-paper">Share what you tried and what came out of it.</p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-2 text-center md:w-56">
          <Button onClick={onSubmit} className="bg-gold text-ink hover:bg-gold-hover">
            + Submit your work
          </Button>
          <p className="m-0 text-xs text-paper/75">{latest ? `${mine.length} submitted · ${SUBMISSION_STATUS_LABEL[latest.status]}` : "Nothing submitted yet"}</p>
        </div>
      </div>
    </section>
  );
}

/* ── The sticky bar ─────────────────────────────────────────────────────── */

function SectionBar({ keys, active, onSubmit }: { keys: BlockKey[]; active: number; onSubmit: () => void }) {
  return (
    <nav
      aria-label="Lesson sections"
      className="sticky top-4 z-30 mt-6 flex items-center gap-2 rounded-full border border-white/70 bg-cream/95 p-1.5 shadow-lg backdrop-blur max-[847px]:top-16"
    >
      <ol className="m-0 flex min-w-0 flex-1 list-none gap-0.5 overflow-x-auto p-0 [scrollbar-width:none]">
        {keys.map((key, i) => (
          <li key={key} className="shrink-0">
            <a
              href={`#${blockId(key)}`}
              aria-current={i === active ? "location" : undefined}
              className={cx(
                "inline-flex h-8 items-center rounded-full px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors sm:px-3",
                i === active ? "bg-ink text-gold-head" : "text-muted hover:bg-white/70 hover:text-ink",
              )}
            >
              {/* On a phone the numbers go, so all four fit beside Submit. */}
              <span className="hidden sm:inline">{i + 1}&nbsp;·&nbsp;</span>
              {BLOCK_LABEL[key]}
            </a>
          </li>
        ))}
      </ol>
      <Button onClick={onSubmit} className="min-h-8 shrink-0 bg-gold px-3.5 text-[13px] text-ink hover:bg-gold-hover">
        Submit
      </Button>
    </nav>
  );
}

/** Which block is under the sticky bar, and how many steps have scrolled into view. */
function useScrollPosition(keys: BlockKey[], steps: number): { active: number; stepsReached: number } {
  const [state, setState] = useState({ active: 0, stepsReached: 0 });
  const signature = keys.join(",");
  useEffect(() => {
    const ids = signature.split(",").map((k) => blockId(k as BlockKey));
    let frame = 0;
    const measure = () => {
      frame = 0;
      // The sticky bar (and, on a phone, the Hub's top bar) take about 7rem.
      const line = 120;
      let active = 0;
      ids.forEach((id, i) => {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) active = i;
      });
      // At the very bottom the last block cannot reach the line; it is still the one being read.
      const page = document.documentElement.scrollHeight;
      if (page > window.innerHeight && window.innerHeight + window.scrollY >= page - 4) active = ids.length - 1;
      let reached = 0;
      for (let i = 1; i <= steps; i++) {
        const el = document.getElementById(`lesson-step-${i}`);
        if (el && el.getBoundingClientRect().top <= window.innerHeight * 0.6) reached = i;
      }
      setState((prev) => (prev.active === active && prev.stepsReached === reached ? prev : { active, stepsReached: reached }));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [signature, steps]);
  return state;
}

/* ── Previous / next ────────────────────────────────────────────────────── */

function PrevNext({ nav }: { nav: LessonNav }) {
  return (
    <nav aria-label="Other lessons" className="mt-10 grid gap-4 sm:grid-cols-2">
      {nav.prev ? (
        <Link href={nav.prev.href} className="glass glass-hover p-5">
          <span className="block text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">← Previous</span>
          <span className="mt-1 block font-bold">{nav.prev.label}</span>
        </Link>
      ) : (
        <span className="hidden sm:block" />
      )}
      {nav.next ? (
        <Link href={nav.next.href} className="glass glass-hover p-5 text-right">
          <span className="block text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">Next →</span>
          <span className="mt-1 block font-bold">{nav.next.label}</span>
        </Link>
      ) : null}
    </nav>
  );
}

/* ── The submit dialog ──────────────────────────────────────────────────── */

function SubmitDialog({ open, onClose, lesson, onSent }: { open: boolean; onClose: () => void; lesson: TrainingLesson; onSent: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [files, setFiles] = useState<SubmissionFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formId = "ai-training-submit";

  return (
    <Modal
      open={open}
      title="Submit your response"
      onClose={() => (pending || uploading ? undefined : onClose())}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={pending || uploading}>
            {pending ? "Sending…" : uploading ? "Uploading…" : "Submit"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const result = await submitLessonResponseAction({ lessonId: lesson.id, title, body, linkUrl: link, files: files.map(({ name, path }) => ({ name, path })) });
            if (result.ok) {
              setTitle("");
              setBody("");
              setLink("");
              setFiles([]);
              onSent();
            } else setError(result.message);
          });
        }}
      >
        <p className="m-0 text-sm text-muted">For “{lesson.title}”. Share what you tried and what came out of it: write it, add a link or attach a file.</p>
        <Field label="Title">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={lesson.title} maxLength={300} />
        </Field>
        <Field label="Your response">
          <textarea
            className={cx(inputClass, "py-2")}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={8}
            maxLength={20000}
            placeholder="What did you ask the AI to do, what did it produce, and how did you use it?"
          />
        </Field>
        <Field label="Link (optional)">
          <input className={inputClass} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https:// (a shared chat, a document, a screenshot)" />
        </Field>
        <AttachFiles files={files} onChange={setFiles} onBusy={setUploading} disabled={pending} />
        <p className="m-0 text-xs text-muted">Only you and the AI Training editors can see your submission.</p>
        {error ? (
          <p className="m-0 text-sm font-semibold text-bronze-deep" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
