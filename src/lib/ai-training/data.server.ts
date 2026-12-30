import "server-only";

import {
  boxKey,
  extensionText,
  formatDay,
  periodLabel,
  type AssignmentChange,
  type AssignmentMark,
  type AssignmentPeriod,
  type AssignmentPerson,
  type Cadence,
  type MarkState,
} from "./assignments";
import { cookies } from "next/headers";
import { fixtureMode, type Unavailable } from "@/lib/meetings/data.server";
import { fixtureFiles } from "@/lib/meetings/files.fixture";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { canShowLesson, visibleCatalog } from "./catalog";
import { toSubmissionFiles, type SubmissionFile } from "./files";
import type {
  LessonStatus,
  SubmissionStatus,
  TrainingCatalog,
  TrainingLesson,
  TrainingLessonSummary,
  TrainingModule,
  TrainingPage,
  TrainingSubmission,
  TrainingTrack,
} from "./types";

/**
 * AI TRAINING, SERVER SIDE: every read and write as the signed-in person, through the role-checked functions of
 * migration 20261225120000 (a DRAFT until it is applied). The database decides: anyone with an active Hub role reads
 * the published program and their own submissions; ai_training_editor (and hub_admin) see drafts and the archive, edit
 * and review. No service key is used here (the sync receiver, src/lib/ai-training/sync-receive.server.ts, is the one
 * place that uses it, for one function).
 *
 * Fixture mode (synthetic, never production): an in-memory example program; the fixture-viewer cookie "manager" or
 * "restricted" is a reader, everyone else an editor (as viewerIsAdmin).
 */

export type Load<T> = { ok: true; value: T } | { ok: false; reason: "forbidden" } | Unavailable;
/** A write: ok, or a message the person can read. */
export type Write<T = undefined> = { ok: true; value: T } | { ok: false; message: string };

type Rpc = Awaited<ReturnType<typeof createRequestClient>>["rpc"];
type DbError = { code?: string; message?: string } | null;

async function db(): Promise<{ rpc: Rpc } | null> {
  const config = supabaseConfig(process.env);
  if (!config) return null;
  const supabase = await createRequestClient(config);
  return { rpc: supabase.rpc.bind(supabase) as Rpc };
}

async function read<T>(fn: string, args: Record<string, unknown>, map: (data: unknown) => T): Promise<Load<T>> {
  const client = await db();
  if (!client) return { ok: false, reason: "not-configured" };
  const { data, error } = await client.rpc(fn, args);
  if (error) return (error as DbError)?.code === "42501" ? { ok: false, reason: "forbidden" } : { ok: false, reason: "unavailable" };
  return { ok: true, value: map(data) };
}

/** Plain words for a refused write. The database's own message is used only for the codes it words for people. */
export function writeMessage(error: DbError, what: string): string {
  const code = error?.code ?? "";
  const message = (error?.message ?? "").replace(/^AI Training: /, "");
  if (code === "42501") return "Only an AI Training editor can do that.";
  if (code === "23505") return what === "lesson" ? "Another lesson in this track already uses that web address." : `A ${what} with that name already exists.`;
  if ((code === "22023" || code === "P0002") && message) return message.charAt(0).toUpperCase() + message.slice(1) + (/[.!?]$/.test(message) ? "" : ".");
  return `The ${what} could not be saved just now. Please try again in a minute.`;
}

async function write<T>(fn: string, args: Record<string, unknown>, what: string, map: (data: unknown) => T): Promise<Write<T>> {
  const client = await db();
  if (!client) return { ok: false, message: "AI Training is not connected in this environment." };
  const { data, error } = await client.rpc(fn, args);
  if (error) return { ok: false, message: writeMessage(error as DbError, what) };
  return { ok: true, value: map(data) };
}

/* ── Row shapes (the database's names) ──────────────────────────────────── */

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);

export const toTrack = (r: Raw): TrainingTrack => ({ id: str(r.id), slug: str(r.slug), title: str(r.title), sortOrder: num(r.sort_order) });
export const toModule = (r: Raw): TrainingModule => ({
  id: str(r.id),
  trackId: str(r.track_id),
  slug: str(r.slug),
  title: str(r.title),
  sortOrder: num(r.sort_order),
  adminOnly: r.admin_only === true,
});
export const toLessonSummary = (r: Raw): TrainingLessonSummary => ({
  id: str(r.id),
  trackId: str(r.track_id),
  moduleId: strOrNull(r.module_id),
  slug: str(r.slug),
  title: str(r.title),
  summary: strOrNull(r.summary),
  weekNumber: typeof r.week_number === "number" ? r.week_number : null,
  sortOrder: num(r.sort_order),
  status: r.status === "published" ? "published" : "draft",
  publishedAt: strOrNull(r.published_at),
});
export const toLesson = (r: Raw): TrainingLesson => ({ ...toLessonSummary(r), bodyMd: str(r.body_md), updatedAt: str(r.updated_at) });
export const toPage = (r: Raw): TrainingPage => ({ key: str(r.key), title: str(r.title), bodyMd: str(r.body_md), updatedAt: strOrNull(r.updated_at) });
export const toSubmission = (r: Raw): TrainingSubmission => {
  const trackSlug = strOrNull(r.track_slug);
  const lessonSlug = strOrNull(r.lesson_slug);
  return {
    id: str(r.id),
    lessonId: strOrNull(r.lesson_id),
    lessonTitle: strOrNull(r.lesson_title),
    lessonHref: trackSlug && lessonSlug ? `/ai-training/${trackSlug}/${lessonSlug}` : null,
    userName: str(r.user_name),
    title: str(r.title),
    body: str(r.body),
    linkUrl: strOrNull(r.link_url),
    files: toSubmissionFiles(r.files),
    status: (["approved", "changes_requested"].includes(str(r.status)) ? r.status : "pending") as SubmissionStatus,
    feedback: str(r.feedback),
    reviewedByName: strOrNull(r.reviewed_by_name),
    reviewedAt: strOrNull(r.reviewed_at),
    createdAt: str(r.created_at),
  };
};

export interface LoadedCatalog extends TrainingCatalog {
  canEdit: boolean;
}

export const toCatalog = (data: unknown): LoadedCatalog => {
  const d = (data ?? {}) as Raw;
  const canEdit = d.can_edit === true;
  // The database already trimmed it for a reader; trimming again here costs nothing and keeps one rule (catalog.ts).
  return { canEdit, ...visibleCatalog({ tracks: arr(d.tracks).map(toTrack), modules: arr(d.modules).map(toModule), lessons: arr(d.lessons).map(toLessonSummary) }, canEdit) };
};

export interface LessonView {
  lesson: TrainingLesson;
  track: TrainingTrack;
  module: TrainingModule | null;
}

const toLessonView = (data: unknown): LessonView | null => {
  if (!data || typeof data !== "object") return null;
  const d = data as Raw;
  return { lesson: toLesson((d.lesson ?? {}) as Raw), track: toTrack((d.track ?? {}) as Raw), module: d.module ? toModule(d.module as Raw) : null };
};

/* ── Fixture (synthetic, never production) ──────────────────────────────── */

type Fixture = { catalog: TrainingCatalog; bodies: Map<string, string>; pages: TrainingPage[]; submissions: (TrainingSubmission & { mine: boolean })[] };
const g = globalThis as unknown as { __aiTrainingFixture?: Fixture };

const FIXTURE_LESSON_MD = `## Objective
Write a clear prompt for an example weekly summary.

## Learn
A good prompt says **who it is for**, **what you need** and **what good looks like**.

<callout icon="💡" color="yellow_bg">
Never paste private customer or employee details into an AI tool.
</callout>

## Practice
1. Open your AI tool.
2. Try "Summarize these example notes in five bullet points for a manager."

## Submit
Share the prompt you used and what you changed after the first answer.`;

function fixture(): Fixture {
  if (g.__aiTrainingFixture) return g.__aiTrainingFixture;
  const track = { id: "00000000-0000-4000-8000-0000000000a1", slug: "example-track", title: "Example Track", sortOrder: 1 };
  const mod = { id: "00000000-0000-4000-8000-0000000000b1", trackId: track.id, slug: "module-1-example-basics", title: "Module 1: Example Basics", sortOrder: 1, adminOnly: false };
  const lesson = (n: number, status: LessonStatus): TrainingLessonSummary => ({
    id: `00000000-0000-4000-8000-0000000000c${n}`,
    trackId: track.id,
    moduleId: mod.id,
    slug: `example-lesson-${n}`,
    title: `Example lesson ${n}`,
    summary: n === 1 ? "A synthetic lesson for previews." : null,
    weekNumber: n,
    sortOrder: n,
    status,
    publishedAt: status === "published" ? "2026-11-01T15:00:00Z" : null,
  });
  const lessons = [lesson(1, "published"), lesson(2, "published"), lesson(3, "draft")];
  g.__aiTrainingFixture = {
    catalog: { tracks: [track], modules: [mod], lessons },
    bodies: new Map(lessons.map((l) => [l.id, FIXTURE_LESSON_MD])),
    pages: [
      { key: "announcement", title: "Announcement", bodyMd: "Welcome to **AI Training** in the Leadership Hub (example text).", updatedAt: null },
      { key: "policy", title: "AI Access & Use Policy", bodyMd: "## Example policy\nUse approved tools only (synthetic text).", updatedAt: null },
    ],
    submissions: [],
  };
  return g.__aiTrainingFixture;
}

/** Fixture mode: the files a submission lists, sized from the in-memory store (as the database takes the size from Storage). */
function fixtureFilesFor(files: { name: string; path: string }[]): SubmissionFile[] {
  return files.map((f) => ({ ...f, size: fixtureFiles().get(f.path)?.bytes.length ?? 0 }));
}

/** Fixture mode: the signed-in person's stand-in user id (the folder their files go in). */
export const FIXTURE_USER_ID = "00000000-0000-4000-8000-0000000000e1";

async function fixtureEditor(): Promise<boolean> {
  return !["manager", "restricted"].includes((await cookies()).get("fixture-viewer")?.value ?? "");
}

/* ── Reads ──────────────────────────────────────────────────────────────── */

export async function loadCatalog(): Promise<Load<LoadedCatalog>> {
  if (fixtureMode()) {
    const canEdit = await fixtureEditor();
    return { ok: true, value: { canEdit, ...visibleCatalog(fixture().catalog, canEdit) } };
  }
  return read("ai_training_catalog", {}, toCatalog);
}

/** One lesson for this reader, or null when it does not exist for them. */
export async function loadLesson(trackSlug: string, slug: string): Promise<Load<LessonView | null>> {
  if (fixtureMode()) {
    const f = fixture();
    const canEdit = await fixtureEditor();
    const track = f.catalog.tracks.find((t) => t.slug === trackSlug);
    const found = track && f.catalog.lessons.find((l) => l.trackId === track.id && l.slug === slug);
    if (!track || !found || !canShowLesson(found, f.catalog.modules, canEdit)) return { ok: true, value: null };
    return { ok: true, value: { track, module: f.catalog.modules.find((m) => m.id === found.moduleId) ?? null, lesson: { ...found, bodyMd: f.bodies.get(found.id) ?? "", updatedAt: "" } } };
  }
  return read("ai_training_lesson", { p_track_slug: trackSlug, p_slug: slug }, toLessonView);
}

/** One lesson by id, for the editor (editors only). */
export async function loadLessonById(id: string): Promise<Load<TrainingLesson | null>> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return { ok: false, reason: "forbidden" };
    const f = fixture();
    const found = f.catalog.lessons.find((l) => l.id === id);
    return { ok: true, value: found ? { ...found, bodyMd: f.bodies.get(found.id) ?? "", updatedAt: "" } : null };
  }
  return read("ai_training_lesson_by_id", { p_id: id }, (d) => (d && typeof d === "object" ? toLesson(d as Raw) : null));
}

export async function loadPages(): Promise<Load<TrainingPage[]>> {
  if (fixtureMode()) return { ok: true, value: fixture().pages };
  return read("ai_training_pages", {}, (d) => arr(d).map(toPage));
}

export async function loadMySubmissions(): Promise<Load<TrainingSubmission[]>> {
  if (fixtureMode()) return { ok: true, value: fixture().submissions.filter((s) => s.mine) };
  return read("ai_training_my_submissions", {}, (d) => arr(d).map(toSubmission));
}

export async function loadReviewList(status: SubmissionStatus | "all"): Promise<Load<TrainingSubmission[]>> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return { ok: false, reason: "forbidden" };
    return { ok: true, value: fixture().submissions.filter((s) => status === "all" || s.status === status) };
  }
  return read("ai_training_review_list", { p_status: status }, (d) => arr(d).map(toSubmission));
}

/** Whether the signed-in person edits AI Training (shapes the screens; the database checks every write again). */
export async function viewerCanEditTraining(): Promise<boolean> {
  if (fixtureMode()) return fixtureEditor();
  const result = await read("ai_training_whoami", {}, (d) => (d as Raw | null)?.can_edit === true);
  return result.ok && result.value;
}

/* ── Writes ─────────────────────────────────────────────────────────────── */

const forbidden = { ok: false as const, message: "Only an AI Training editor can do that." };

export async function submitResponse(input: { lessonId: string; title: string; body: string; linkUrl: string | null; files: { name: string; path: string }[] }): Promise<Write<string>> {
  if (fixtureMode()) {
    const f = fixture();
    const lesson = f.catalog.lessons.find((l) => l.id === input.lessonId);
    if (!lesson) return { ok: false, message: "That lesson is not available." };
    const id = crypto.randomUUID();
    f.submissions.unshift({
      id,
      mine: true,
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      lessonHref: `/ai-training/example-track/${lesson.slug}`,
      userName: "Example Person",
      title: input.title || lesson.title,
      body: input.body,
      linkUrl: input.linkUrl,
      files: fixtureFilesFor(input.files),
      status: "pending",
      feedback: "",
      reviewedByName: null,
      reviewedAt: null,
      createdAt: new Date().toISOString(),
    });
    return { ok: true, value: id };
  }
  return write("ai_training_submit", { p_lesson_id: input.lessonId, p_title: input.title, p_body: input.body, p_link_url: input.linkUrl, p_files: input.files }, "submission", (d) => str(d));
}

export async function editSubmission(input: { id: string; title: string; body: string; linkUrl: string | null; files: { name: string; path: string }[] }): Promise<Write<boolean>> {
  if (fixtureMode()) {
    const s = fixture().submissions.find((x) => x.id === input.id && x.mine && x.status !== "approved");
    if (!s) return { ok: true, value: false };
    Object.assign(s, { title: input.title, body: input.body, linkUrl: input.linkUrl, files: fixtureFilesFor(input.files), status: "pending" });
    return { ok: true, value: true };
  }
  return write("ai_training_edit_submission", { p_id: input.id, p_title: input.title, p_body: input.body, p_link_url: input.linkUrl, p_files: input.files }, "submission", (d) => d === true);
}

export async function reviewSubmission(input: { id: string; status: SubmissionStatus; feedback: string }): Promise<Write> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const s = fixture().submissions.find((x) => x.id === input.id);
    if (s) Object.assign(s, { status: input.status, feedback: input.feedback, reviewedByName: input.status === "pending" ? null : "Example Editor", reviewedAt: input.status === "pending" ? null : new Date().toISOString() });
    return { ok: true, value: undefined };
  }
  return write("ai_training_review", { p_id: input.id, p_status: input.status, p_feedback: input.feedback }, "review", () => undefined);
}

export interface LessonInput {
  trackId: string;
  moduleId: string | null;
  slug: string;
  title: string;
  summary: string | null;
  bodyMd: string;
  weekNumber: number | null;
  status: LessonStatus;
}

/** Creates (no id) or updates a lesson. `firstPublished`: published now and never before. */
export async function saveLesson(id: string | null, input: LessonInput): Promise<Write<{ id: string; firstPublished: boolean }>> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const f = fixture();
    const clash = f.catalog.lessons.find((l) => l.trackId === input.trackId && l.slug === input.slug && l.id !== id);
    if (clash) return { ok: false, message: "Another lesson in this track already uses that web address." };
    const existing = id ? f.catalog.lessons.find((l) => l.id === id) : undefined;
    if (id && !existing) return { ok: false, message: "That lesson no longer exists." };
    const newId = id ?? crypto.randomUUID();
    const firstPublished = input.status === "published" && !existing?.publishedAt;
    const row: TrainingLessonSummary = {
      id: newId,
      trackId: input.trackId,
      moduleId: input.moduleId,
      slug: input.slug,
      title: input.title,
      summary: input.summary,
      weekNumber: input.weekNumber,
      sortOrder: existing?.sortOrder ?? Math.max(0, ...f.catalog.lessons.map((l) => l.sortOrder)) + 1,
      status: input.status,
      publishedAt: existing?.publishedAt ?? (input.status === "published" ? new Date().toISOString() : null),
    };
    f.catalog.lessons = existing ? f.catalog.lessons.map((l) => (l.id === newId ? row : l)) : [...f.catalog.lessons, row];
    f.bodies.set(newId, input.bodyMd);
    return { ok: true, value: { id: newId, firstPublished } };
  }
  return write(
    "ai_training_save_lesson",
    {
      p_id: id,
      p_track_id: input.trackId,
      p_module_id: input.moduleId,
      p_slug: input.slug,
      p_title: input.title,
      p_summary: input.summary,
      p_body_md: input.bodyMd,
      p_week_number: input.weekNumber,
      p_status: input.status,
    },
    "lesson",
    (d) => ({ id: str((d as Raw | null)?.id), firstPublished: (d as Raw | null)?.first_published === true }),
  );
}

export async function deleteLesson(id: string): Promise<Write> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    fixture().catalog.lessons = fixture().catalog.lessons.filter((l) => l.id !== id);
    return { ok: true, value: undefined };
  }
  return write("ai_training_delete_lesson", { p_id: id }, "lesson", () => undefined);
}

export async function moveLesson(id: string, direction: "up" | "down"): Promise<Write> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const lessons = fixture().catalog.lessons;
    const cur = lessons.find((l) => l.id === id);
    if (!cur) return { ok: true, value: undefined };
    const peers = lessons.filter((l) => l.trackId === cur.trackId && l.moduleId === cur.moduleId && (direction === "up" ? l.sortOrder < cur.sortOrder : l.sortOrder > cur.sortOrder));
    const nb = peers.sort((a, b) => (direction === "up" ? b.sortOrder - a.sortOrder : a.sortOrder - b.sortOrder))[0];
    if (nb) [cur.sortOrder, nb.sortOrder] = [nb.sortOrder, cur.sortOrder];
    return { ok: true, value: undefined };
  }
  return write("ai_training_move_lesson", { p_id: id, p_direction: direction }, "lesson order", () => undefined);
}

export async function saveModule(id: string | null, input: { trackId: string; title: string; slug: string; adminOnly: boolean }): Promise<Write<string>> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const f = fixture();
    if (id) {
      f.catalog.modules = f.catalog.modules.map((m) => (m.id === id ? { ...m, title: input.title, adminOnly: input.adminOnly } : m));
      return { ok: true, value: id };
    }
    if (f.catalog.modules.some((m) => m.trackId === input.trackId && m.slug === input.slug)) return { ok: false, message: "A module with that name already exists." };
    const newId = crypto.randomUUID();
    f.catalog.modules.push({ id: newId, trackId: input.trackId, slug: input.slug, title: input.title, adminOnly: input.adminOnly, sortOrder: f.catalog.modules.length + 1 });
    return { ok: true, value: newId };
  }
  return write("ai_training_save_module", { p_id: id, p_track_id: input.trackId, p_title: input.title, p_slug: input.slug, p_admin_only: input.adminOnly }, "module", (d) => str(d));
}

export async function deleteModule(id: string): Promise<Write> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    fixture().catalog.modules = fixture().catalog.modules.filter((m) => m.id !== id);
    return { ok: true, value: undefined };
  }
  return write("ai_training_delete_module", { p_id: id }, "module", () => undefined);
}

export async function addTrack(input: { title: string; slug: string }): Promise<Write<string>> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const f = fixture();
    if (f.catalog.tracks.some((t) => t.slug === input.slug)) return { ok: false, message: "A track with that name already exists." };
    const id = crypto.randomUUID();
    f.catalog.tracks.push({ id, slug: input.slug, title: input.title, sortOrder: f.catalog.tracks.length + 1 });
    return { ok: true, value: id };
  }
  return write("ai_training_add_track", { p_title: input.title, p_slug: input.slug }, "track", (d) => str(d));
}

export async function savePage(key: string, title: string, bodyMd: string): Promise<Write> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const f = fixture();
    f.pages = [...f.pages.filter((p) => p.key !== key), { key, title, bodyMd, updatedAt: new Date().toISOString() }];
    return { ok: true, value: undefined };
  }
  return write("ai_training_save_page", { p_key: key, p_title: title, p_body_md: bodyMd }, "page", () => undefined);
}

/* ── Files on a submission ──────────────────────────────────────────────── */

/**
 * The signed-in person's Storage client for the attachment steps (src/lib/ai-training/files.server.ts), or why there is
 * none. Fixture mode uses an in-memory store and a stand-in user id; an editor there may open everyone's files.
 */
export async function trainingFilesContext(): Promise<
  { ok: true; ctx: import("./files.server").TrainingFilesCtx; canSeeAll: boolean } | { ok: false; message: string }
> {
  if (fixtureMode()) return { ok: true, ctx: { client: null, fixtureUserId: FIXTURE_USER_ID }, canSeeAll: await fixtureEditor() };
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, message: "AI Training is not connected in this environment, so files cannot be attached here." };
  const client = (await createRequestClient(config)) as unknown as import("./files.server").TrainingFilesClient;
  // Who may open which file is the bucket's decision (the author, or a reviewer); canSeeAll only matters in fixture mode.
  return { ok: true, ctx: { client }, canSeeAll: false };
}

/* ── Assignments (the twice-monthly AI assignment tracker; Pau, 15 Dec 2026) ─────────────────────────────────────── */

/** The roster, the marks and who submitted in the Hub, as the database returns them (editors only; migration 20270105120000). */
export interface LoadedAssignments {
  people: AssignmentPerson[];
  marks: AssignmentMark[];
  submitters: { id?: string; userName: string; status: SubmissionStatus; createdAt: string }[];
  /** The period a reviewer chose for a submission, by its id (migration 20270112120000). */
  periods: { submissionId: string; period: AssignmentPeriod }[];
  /** The latest changes, newest first (migration 20270113120000; none before it is applied). */
  changes: AssignmentChange[];
}

/** A row's half of a month, or its week; null when it has neither. */
const toPeriod = (r: Raw): AssignmentPeriod | null =>
  str(r.week) ? { week: str(r.week) } : str(r.month) ? { month: str(r.month), half: r.half === 1 ? 1 : 0 } : null;

const toMark = (m: Raw): AssignmentMark[] => {
  const period = toPeriod(m);
  if (!period || (m.state !== "done" && m.state !== "extended")) return [];
  const extension = { requestedOn: strOrNull(m.requested_on), dueOn: strOrNull(m.due_on), approvedBy: strOrNull(m.approved_by) };
  return [{ personId: str(m.person_id), period, state: m.state, ...(m.state === "extended" || extension.dueOn ? { extension } : {}) }];
};

const markWords = (mark?: Pick<AssignmentMark, "state" | "extension">): string =>
  !mark ? "No mark" : mark.state === "done" ? "Done by hand" : `More time${mark.extension ? ` (${extensionText(mark.extension)})` : ""}`;

const CADENCE_WORDS = { half: "twice a month", week: "weekly" };

/** One row of the change history, in words. */
function toChange(c: Raw): AssignmentChange {
  const words = (value: unknown): string => {
    const v = value && typeof value === "object" ? (value as Raw) : null;
    if (c.what === "mark") return markWords(v ? toMark({ ...v, month: c.month, half: c.half, week: c.week })[0] : undefined);
    if (c.what === "period") {
      const period = v ? toPeriod(v) : null;
      return period ? `counts for ${periodLabel(period)}` : "period worked out from the day it was sent";
    }
    if (!v) return "not on the roster";
    const start = strOrNull(v.start_date);
    return ["on the roster", CADENCE_WORDS[v.cadence === "week" ? "week" : "half"], strOrNull(v.group_name), start && `started ${formatDay(start)}`].filter(Boolean).join(", ");
  };
  return {
    id: String(c.id ?? ""),
    at: str(c.at),
    by: strOrNull(c.by_name),
    personId: strOrNull(c.person_id),
    personName: strOrNull(c.person_name),
    submissionId: strOrNull(c.submission_id),
    period: c.what === "mark" ? toPeriod(c) : null,
    before: words(c.before),
    after: words(c.after),
  };
}

export const toAssignments = (d: unknown): LoadedAssignments => {
  const r = (d ?? {}) as Raw;
  return {
    people: arr(r.people).map((p) => ({
      id: str(p.id),
      name: str(p.name),
      group: strOrNull(p.group_name),
      startDate: strOrNull(p.start_date),
      sortOrder: typeof p.sort_order === "number" ? p.sort_order : null,
      cadence: p.cadence === "week" ? "week" : "half",
    })),
    marks: [...arr(r.marks), ...arr(r.week_marks)].flatMap(toMark),
    submitters: arr(r.submitters)
      .filter((s) => str(s.userName) && str(s.createdAt))
      .map((s) => ({
        ...(str(s.id) ? { id: str(s.id) } : {}),
        userName: str(s.userName),
        status: (["approved", "changes_requested"].includes(str(s.status)) ? s.status : "pending") as SubmissionStatus,
        createdAt: str(s.createdAt),
      })),
    periods: arr(r.periods).flatMap((p) => {
      const period = toPeriod(p);
      return period && str(p.submission_id) ? [{ submissionId: str(p.submission_id), period }] : [];
    }),
    changes: arr(r.changes).filter((c) => str(c.at)).map(toChange),
  };
};

/** Fixture mode: an in-memory roster (synthetic, never production). */
type FixtureAssignments = LoadedAssignments;
const fixtureAssignmentsKey = Symbol.for("hub.ai-training.assignments.fixture");
function fixtureAssignments(): FixtureAssignments {
  const g = globalThis as unknown as Record<symbol, FixtureAssignments | undefined>;
  g[fixtureAssignmentsKey] ??= { people: [], marks: [], submitters: [], periods: [], changes: [] };
  return g[fixtureAssignmentsKey]!;
}
/** The database's triggers write the history down; fixture mode does it here. */
function fixtureChange(change: Pick<AssignmentChange, "before" | "after"> & Partial<AssignmentChange>): void {
  const f = fixtureAssignments();
  f.changes = [{ id: crypto.randomUUID(), at: new Date().toISOString(), by: "Example Editor", personId: null, personName: null, submissionId: null, period: null, ...change }, ...f.changes];
}

export async function loadAssignments(since: string): Promise<Load<LoadedAssignments>> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return { ok: false, reason: "forbidden" };
    const f = fixtureAssignments();
    const submitters = fixture().submissions.map((s) => ({ id: s.id, userName: s.userName, status: s.status, createdAt: s.createdAt }));
    return { ok: true, value: { people: [...f.people], marks: [...f.marks], periods: [...f.periods], changes: [...f.changes], submitters } };
  }
  return read("ai_training_assignments", { p_since: since }, toAssignments);
}

export async function addAssignmentPeople(input: { names: string[]; group: string | null; startDate: string | null }): Promise<Write<number>> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const f = fixtureAssignments();
    const have = new Set(f.people.map((p) => p.name.trim().toLowerCase()));
    let added = 0;
    for (const name of input.names) {
      if (have.has(name.toLowerCase())) continue;
      have.add(name.toLowerCase());
      f.people.push({ id: crypto.randomUUID(), name, group: input.group, startDate: input.startDate, sortOrder: null, cadence: "half" });
      added++;
    }
    return added ? { ok: true, value: added } : { ok: false, message: "Those names are already on the roster." };
  }
  return write("ai_training_assignment_add", { p_names: input.names, p_group: input.group, p_start: input.startDate }, "roster", (d) => (typeof d === "number" ? d : 0));
}

export async function removeAssignmentPerson(id: string): Promise<Write> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const f = fixtureAssignments();
    f.people = f.people.filter((p) => p.id !== id);
    f.marks = f.marks.filter((m) => m.personId !== id);
    return { ok: true, value: undefined };
  }
  return write("ai_training_assignment_remove", { p_id: id }, "roster", () => undefined);
}

export interface MarkInput {
  personId: string;
  period: AssignmentPeriod;
  /** "done" keeps an extension already recorded; null clears the mark. */
  state: MarkState | null;
  /** With "extended". A blank approver is the editor themself. */
  extension?: { requestedOn: string; dueOn: string; approvedBy: string };
}

/** A period as the database functions take it. */
const periodArgs = (period: AssignmentPeriod) =>
  "week" in period ? { p_month: null, p_half: null, p_week: period.week } : { p_month: period.month, p_half: period.half, p_week: null };

export async function setAssignmentMark(input: MarkInput): Promise<Write> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const f = fixtureAssignments();
    const key = boxKey(input.personId, input.period);
    const old = f.marks.find((m) => boxKey(m.personId, m.period) === key);
    const extension = input.state === "extended" && input.extension ? { ...input.extension, approvedBy: input.extension.approvedBy || "Example Editor" } : old?.extension;
    f.marks = f.marks.filter((m) => m !== old);
    if (input.state) f.marks.push({ personId: input.personId, period: input.period, state: input.state, ...(extension ? { extension } : {}) });
    fixtureChange({ personId: input.personId, personName: f.people.find((p) => p.id === input.personId)?.name ?? null, period: input.period, before: markWords(old), after: markWords(input.state ? { state: input.state, extension } : undefined) });
    return { ok: true, value: undefined };
  }
  return write(
    "ai_training_assignment_set",
    {
      p_person: input.personId,
      ...periodArgs(input.period),
      p_state: input.state,
      p_requested: input.extension?.requestedOn ?? null,
      p_due: input.extension?.dueOn ?? null,
      p_approved_by: input.extension?.approvedBy ?? null,
    },
    "mark",
    () => undefined,
  );
}

/** How often someone has an assignment, and when they started. */
export async function setAssignmentPerson(input: { id: string; cadence: Cadence; startDate: string | null }): Promise<Write> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const f = fixtureAssignments();
    f.people = f.people.map((p) => (p.id === input.id ? { ...p, cadence: input.cadence, startDate: input.startDate } : p));
    return { ok: true, value: undefined };
  }
  return write("ai_training_assignment_person", { p_id: input.id, p_cadence: input.cadence, p_start: input.startDate }, "roster", () => undefined);
}

/** Which period a submission is for, wherever it was submitted; the tracker follows it instead of working it out. */
export async function setSubmissionPeriod(input: { app: "hub" | "sunny" | "bubbles"; id: string; period: AssignmentPeriod }): Promise<Write> {
  if (fixtureMode()) {
    if (!(await fixtureEditor())) return forbidden;
    const f = fixtureAssignments();
    f.periods = [...f.periods.filter((p) => p.submissionId !== input.id), { submissionId: input.id, period: input.period }];
    return { ok: true, value: undefined };
  }
  return write("ai_training_assignment_period", { p_app: input.app, p_submission: input.id, ...periodArgs(input.period) }, "period", () => undefined);
}
