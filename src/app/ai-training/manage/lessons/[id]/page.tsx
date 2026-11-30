import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { loadCatalog, loadLessonById } from "@/lib/ai-training/data.server";
import { LessonEditor } from "../../../_components/LessonEditor";
import { TrainingNotice } from "../../../_components/TrainingNotice";

export const metadata: Metadata = { title: "Edit lesson" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Params = Promise<{ id: string }>;

/** One sample param so the page shell can be prepared ahead; each lesson loads per request. */
export function generateStaticParams() {
  return [{ id: "new" }];
}
type Search = Promise<{ track?: string | string[] }>;

export default function EditLessonPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the lesson…</p>}>
      <Editor params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** `/ai-training/manage/lessons/new?track=<id>` creates; a lesson id edits. Editors only (the database checks). */
async function Editor({ params, searchParams }: { params: Params; searchParams: Search }) {
  await connection();
  const { id } = await params;
  const { track } = await searchParams;
  const isNew = id === "new";
  const [catalog, lesson] = await Promise.all([loadCatalog(), isNew || !UUID.test(id) ? null : loadLessonById(id)]);
  if (!catalog.ok) return <TrainingNotice why={catalog.reason} title="Manage AI Training" />;
  // Only an editor reads a lesson by id; for anyone else (or a new lesson) ask the database who they are.
  if (lesson && !lesson.ok) return <TrainingNotice why={lesson.reason} title="Manage AI Training" />;
  if (!catalog.value.canEdit) return <TrainingNotice why="forbidden" title="Manage AI Training" />;
  return <LessonEditor catalog={catalog.value} lesson={lesson?.ok ? lesson.value : null} isNew={isNew} defaultTrackId={typeof track === "string" ? track : null} />;
}
