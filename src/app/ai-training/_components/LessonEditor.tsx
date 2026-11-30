"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, ButtonLink, EmptyState, Field, PageHeader, cx, inputClass } from "@/components/ui";
import { slugify } from "@/lib/ai-training/catalog";
import { nextModuleName } from "@/lib/ai-training/module-name";
import type { LessonStatus, TrainingCatalog, TrainingLesson } from "@/lib/ai-training/types";
import { saveLessonAction } from "../actions";
import { MarkdownSplit } from "./ManageScreen";

/** The Module list's value for "+ New module…". Never a real id (ids are UUIDs). */
const NEW_MODULE = "__new__";

/** Creating or editing one lesson (editors), as in Ask Sunny's lesson editor. */
export function LessonEditor({ catalog, lesson, isNew, defaultTrackId }: { catalog: TrainingCatalog; lesson: TrainingLesson | null; isNew: boolean; defaultTrackId: string | null }) {
  const back = (
    <Link href="/ai-training/manage" className="inline-flex items-center gap-1 self-start text-xs font-semibold tracking-[0.14em] text-muted uppercase hover:text-ink">
      ← Manage AI Training
    </Link>
  );
  if (!isNew && !lesson) {
    return (
      <>
        {back}
        <EmptyState>Lesson not found. It may have been deleted.</EmptyState>
      </>
    );
  }
  if (!catalog.tracks.length) {
    return (
      <>
        {back}
        <EmptyState>Add a track first. Every lesson belongs to a track: add one from Manage AI Training.</EmptyState>
      </>
    );
  }
  return (
    <>
      {back}
      <Form catalog={catalog} lesson={lesson} defaultTrackId={defaultTrackId} />
    </>
  );
}

const select = cx(inputClass, "appearance-auto");

function Form({ catalog, lesson, defaultTrackId }: { catalog: TrainingCatalog; lesson: TrainingLesson | null; defaultTrackId: string | null }) {
  const router = useRouter();
  const [trackId, setTrackId] = useState(lesson?.trackId ?? (catalog.tracks.some((t) => t.id === defaultTrackId) ? defaultTrackId! : catalog.tracks[0].id));
  const [moduleId, setModuleId] = useState(lesson?.moduleId ?? "");
  const [newModuleTitle, setNewModuleTitle] = useState("");
  const [title, setTitle] = useState(lesson?.title ?? "");
  const [slug, setSlug] = useState(lesson?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(!!lesson);
  const [summary, setSummary] = useState(lesson?.summary ?? "");
  const [week, setWeek] = useState(lesson?.weekNumber != null ? String(lesson.weekNumber) : "");
  const [status, setStatus] = useState<LessonStatus>(lesson?.status ?? "draft");
  const [body, setBody] = useState(lesson?.bodyMd ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const modules = catalog.modules.filter((m) => m.trackId === trackId).sort((a, b) => a.sortOrder - b.sortOrder);
  const track = catalog.tracks.find((t) => t.id === trackId);
  const saveButton = (
    <Button type="submit" variant="primary" disabled={pending}>
      {pending ? "Saving…" : "Save"}
    </Button>
  );

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setSaved(false);
        start(async () => {
          const result = await saveLessonAction({
            id: lesson?.id ?? null,
            trackId,
            moduleId: moduleId && moduleId !== NEW_MODULE ? moduleId : null,
            newModuleTitle: moduleId === NEW_MODULE ? newModuleTitle : null,
            slug,
            title,
            summary,
            bodyMd: body,
            weekNumber: week,
            status,
          });
          if (!result.ok) setError(result.message);
          else if (!lesson && result.value) router.replace(`/ai-training/manage/lessons/${result.value.lessonId}`);
          else {
            if (moduleId === NEW_MODULE && result.value?.moduleId) {
              // The module now exists: the next save files the lesson in it rather than creating it again.
              setModuleId(result.value.moduleId);
              setNewModuleTitle("");
            }
            setSaved(true);
            router.refresh();
          }
        });
      }}
    >
      <PageHeader eyebrow="AI TRAINING" title={lesson ? "Edit lesson" : "New lesson"}>
        {lesson && track ? <ButtonLink href={`/ai-training/${track.slug}/${lesson.slug}`}>View lesson</ButtonLink> : null}
        {saveButton}
      </PageHeader>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Field label="Track">
          <select
            className={select}
            value={trackId}
            onChange={(e) => {
              setTrackId(e.target.value);
              setModuleId("");
            }}
          >
            {catalog.tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex flex-col gap-2">
          <Field label="Module">
            <select
              className={select}
              value={moduleId}
              onChange={(e) => {
                if (e.target.value === NEW_MODULE && moduleId !== NEW_MODULE) setNewModuleTitle(nextModuleName(modules));
                setModuleId(e.target.value);
              }}
            >
              <option value="">No module</option>
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                  {m.adminOnly ? " (editors only)" : ""}
                </option>
              ))}
              <option value={NEW_MODULE}>+ New module…</option>
            </select>
          </Field>
          {moduleId === NEW_MODULE ? (
            <Field label="New module name">
              <input className={inputClass} value={newModuleTitle} onChange={(e) => setNewModuleTitle(e.target.value)} placeholder="Module 6: Working with agents" />
            </Field>
          ) : null}
          {moduleId === NEW_MODULE ? <p className="m-0 text-xs text-muted">Created when you save this lesson.</p> : null}
        </div>
        <Field label="Status">
          <select className={select} value={status} onChange={(e) => setStatus(e.target.value as LessonStatus)}>
            <option value="draft">Draft (only editors see it)</option>
            <option value="published">Published</option>
          </select>
        </Field>
        <div className="lg:col-span-2">
          <Field label="Title">
            <input
              className={inputClass}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
              maxLength={300}
              required
            />
          </Field>
        </div>
        <Field label="Lesson number (optional)">
          <input className={inputClass} value={week} onChange={(e) => setWeek(e.target.value)} inputMode="numeric" placeholder="e.g. 4" />
        </Field>
        <div className="lg:col-span-2">
          <Field label="Summary (shown on the lesson card)">
            <textarea className={cx(inputClass, "py-2")} value={summary} onChange={(e) => setSummary(e.target.value)} rows={2} maxLength={2000} />
          </Field>
        </div>
        <div className="flex flex-col gap-1">
          <Field label="Web address">
            <input
              className={inputClass}
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugTouched(true);
              }}
              placeholder="filled in from the title"
            />
          </Field>
          <p className="m-0 text-xs break-all text-muted">
            /ai-training/{track?.slug}/{slugify(slug || title)}
          </p>
        </div>
      </div>
      <MarkdownSplit value={body} onChange={setBody} label="Lesson content (Notion-style markdown)" />
      {error ? (
        <p className="m-0 text-sm font-semibold text-bronze-deep" role="alert">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className="m-0 text-sm text-muted" role="status">
          Saved.
        </p>
      ) : null}
      <div>{saveButton}</div>
    </form>
  );
}
