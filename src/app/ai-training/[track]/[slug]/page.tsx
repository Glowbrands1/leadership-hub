import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { lessonNav } from "@/lib/ai-training/catalog";
import { loadCatalog, loadLesson, loadMySubmissions } from "@/lib/ai-training/data.server";
import { lessonDisplayTitle } from "@/lib/ai-training/lesson-layout";
import { LessonScreen } from "../../_components/LessonScreen";
import { TrainingNotice } from "../../_components/TrainingNotice";

export const metadata: Metadata = { title: "AI Training" };

type Params = Promise<{ track: string; slug: string }>;

/** One sample param so the page shell can be prepared ahead (as the meeting history does); each lesson loads per request. */
export function generateStaticParams() {
  return [{ track: "example-track", slug: "example-lesson-1" }];
}

export default function LessonPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the lesson…</p>}>
      <Lesson params={params} />
    </Suspense>
  );
}

async function Lesson({ params }: { params: Params }) {
  await connection();
  const { track, slug } = await params;
  const [view, catalog, mine] = await Promise.all([loadLesson(track, slug), loadCatalog(), loadMySubmissions()]);
  if (!view.ok) return <TrainingNotice why={view.reason} />;
  if (!catalog.ok) return <TrainingNotice why={catalog.reason} />;
  const found = view.value;
  const nav = found ? lessonNav(catalog.value, track, found.lesson.id, lessonDisplayTitle) : null;
  return (
    <LessonScreen
      view={found}
      nav={nav}
      canEdit={catalog.value.canEdit}
      mine={found && mine.ok ? mine.value.filter((s) => s.lessonId === found.lesson.id) : []}
    />
  );
}
