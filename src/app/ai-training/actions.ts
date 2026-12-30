"use server";

import { refresh } from "next/cache";
import { periodKey, periodRange, periodsThrough, type AssignmentPeriod, type Cadence } from "@/lib/ai-training/assignments";
import { hubToday } from "@/lib/ai-training/assignments.server";
import { slugify } from "@/lib/ai-training/catalog";
import {
  addAssignmentPeople,
  addTrack,
  deleteLesson,
  deleteModule,
  editSubmission,
  loadLessonById,
  moveLesson,
  removeAssignmentPerson,
  reviewSubmission,
  saveLesson,
  saveModule,
  savePage,
  setAssignmentMark,
  setAssignmentPerson,
  setSubmissionPeriod,
  submitResponse,
  trainingFilesContext,
  type Write,
} from "@/lib/ai-training/data.server";
import { cleanSubmissionFiles, extensionOf, fail, looksLike, parseTrainingPath, validateTrainingUpload, type SubmissionFile, type TrainingFileReply } from "@/lib/ai-training/files";
import { finishTrainingUpload, openTrainingFile, prepareTrainingUpload, type OpenedTrainingFile, type PreparedTrainingUpload } from "@/lib/ai-training/files.server";
import { fixtureMode } from "@/lib/meetings/data.server";
import { fixtureFiles } from "@/lib/meetings/files.fixture";
import { cleanNewModuleTitle } from "@/lib/ai-training/module-name";
import { isRemoteApp, type RemoteApp } from "@/lib/ai-training/remote";
import { openRemote, reviewRemote } from "@/lib/ai-training/remote.server";
import type { LessonStatus, SubmissionStatus } from "@/lib/ai-training/types";

/**
 * AI TRAINING'S SERVER FUNCTIONS (the same set as Ask Sunny's, without publishing to another app).
 *
 * A Server Function can be called directly by anyone who can reach the Hub, so every input is checked here rather
 * than trusting the form that sent it; WHO may call each one is the database's decision (every write goes through a
 * role-checked function as the signed-in person, src/lib/ai-training/data.server.ts). They RETURN failures rather than
 * throwing: a production build replaces a thrown message with a generic one, and "that web address is taken" is
 * something the editor needs to read.
 */

export type ActionResult<T = undefined> = { ok: true; value?: T } | { ok: false; message: string };

class Invalid extends Error {}

async function attempt<T>(work: () => Promise<Write<T>>): Promise<ActionResult<T>> {
  try {
    const result = await work();
    if (!result.ok) return result;
    // Re-render the page with fresh data (every AI Training page reads the database per request; nothing is cached).
    refresh();
    return { ok: true, value: result.value };
  } catch (error) {
    return { ok: false, message: error instanceof Invalid ? error.message : "Something went wrong. Please try again." };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function id(value: unknown, what = "item"): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new Invalid(`Unknown ${what}.`);
  return value;
}

function textField(value: unknown, label: string, max: number, required = true): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (required && !s) throw new Invalid(`${label} is required.`);
  if (s.length > max) throw new Invalid(`${label} is too long (${max.toLocaleString("en-US")} characters at most).`);
  return s;
}

function linkField(value: unknown): string | null {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s) return null;
  if (!/^https?:\/\/\S+$/i.test(s) || s.length > 2000) throw new Invalid("The link must start with http:// or https://.");
  return s;
}

function response(input: { body?: unknown; linkUrl?: unknown; files?: unknown }) {
  const body = textField(input.body, "Your response", 20_000, false);
  const linkUrl = linkField(input.linkUrl);
  const files = cleanSubmissionFiles(input.files);
  if (typeof files === "string") throw new Invalid(files);
  if (!body && !linkUrl && files.length === 0) throw new Invalid("Write a response or attach a file.");
  return { body, linkUrl, files };
}

/* ── Everyone ───────────────────────────────────────────────────────────── */

export async function submitLessonResponseAction(input: {
  lessonId: string;
  title: string;
  body: string;
  linkUrl: string;
  files?: { name: string; path: string }[];
}): Promise<ActionResult> {
  return attempt(async () => {
    const lessonId = id(input?.lessonId, "lesson");
    const { body, linkUrl, files } = response(input);
    const saved = await submitResponse({ lessonId, title: textField(input.title, "Title", 300, false), body, linkUrl, files });
    return saved.ok ? { ok: true, value: undefined } : saved;
  });
}

export async function editMySubmissionAction(input: {
  id: string;
  title: string;
  body: string;
  linkUrl: string;
  files?: { name: string; path: string }[];
}): Promise<ActionResult> {
  return attempt(async () => {
    const submissionId = id(input?.id, "submission");
    const { body, linkUrl, files } = response(input);
    const saved = await editSubmission({ id: submissionId, title: textField(input.title, "Title", 300), body, linkUrl, files });
    if (!saved.ok) return saved;
    return saved.value ? { ok: true, value: undefined } : { ok: false, message: "That submission can no longer be edited." };
  });
}

/* ── Files on a response (anyone who can submit; the bucket decides who may add and open) ── */

/** Step 1 of attaching a file: a one-time address to upload it to, in the signed-in person's own folder. */
export async function prepareTrainingFileAction(input: { name: string; size: number }): Promise<TrainingFileReply<PreparedTrainingUpload>> {
  try {
    const c = await trainingFilesContext();
    return c.ok ? await prepareTrainingUpload(c.ctx, input) : fail(c.message);
  } catch {
    return fail("The file could not be uploaded. Nothing was attached; try again in a moment.");
  }
}

/** Step 2: the file arrived; check it is what its name says and return what the response will list. */
export async function finishTrainingFileAction(input: { path: string; name: string }): Promise<TrainingFileReply<SubmissionFile>> {
  try {
    const c = await trainingFilesContext();
    return c.ok ? await finishTrainingUpload(c.ctx, input) : fail(c.message);
  } catch {
    return fail("The file could not be checked. Nothing was attached; try again in a moment.");
  }
}

/**
 * Open a file on a response: a link for one hour, for the author or an AI Training reviewer. A response made in Ask Sunny
 * or Ask Bubbles (`source`) is opened by that app, which signs the link (src/lib/ai-training/remote.server.ts).
 */
export async function openTrainingFileAction(input: { path: string; name?: string; source?: RemoteApp; submissionId?: string }): Promise<TrainingFileReply<OpenedTrainingFile>> {
  try {
    if (input?.source !== undefined) {
      if (!isRemoteApp(input.source) || typeof input.submissionId !== "string" || !UUID.test(input.submissionId)) return fail("That file is not available.");
      if (typeof input.path !== "string" || !input.path || input.path.length > 300) return fail("That file is not available.");
      const r = await openRemote({ app: input.source, submissionId: input.submissionId, path: input.path });
      return r.ok ? { ok: true, data: { kind: "url", url: r.url } } : fail(r.message);
    }
    const c = await trainingFilesContext();
    return c.ok ? await openTrainingFile(c.ctx, input, undefined, c.canSeeAll) : fail(c.message);
  } catch {
    return fail("The file could not be opened. Try again in a moment.");
  }
}

/** Fixture mode only: puts the bytes in the fake in-memory store (refused anywhere else). */
export async function putFixtureTrainingFileAction(form: FormData): Promise<TrainingFileReply<{ path: string }>> {
  if (!fixtureMode()) return fail("File storage is not available here. Nothing was uploaded.");
  const path = form.get("path");
  const file = form.get("file");
  const parsed = parseTrainingPath(path);
  if (!parsed || !(file instanceof Blob)) return fail("That file could not be read.");
  const bad = validateTrainingUpload(`x.${parsed.ext}`, file.size);
  if (bad) return fail(bad);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLike(extensionOf(`x.${parsed.ext}`) as string, bytes.slice(0, 16))) return fail("The file does not look like its type.");
  fixtureFiles().set(path as string, { bytes, mime: file.type || "application/octet-stream" });
  return { ok: true, data: { path: path as string } };
}

/* ── Editors (the database refuses anyone else) ─────────────────────────── */

export async function saveLessonAction(input: {
  id: string | null;
  trackId: string;
  moduleId: string | null;
  slug: string;
  title: string;
  summary: string;
  bodyMd: string;
  weekNumber: string;
  status: LessonStatus;
  /** Set when the editor chose "+ New module…": the module is created first, then the lesson saved into it. */
  newModuleTitle?: string | null;
}): Promise<ActionResult<{ lessonId: string; moduleId: string | null }>> {
  return attempt(async () => {
    const title = textField(input?.title, "Title", 300);
    const trackId = id(input.trackId, "track");
    const newModuleTitle = typeof input.newModuleTitle === "string" ? cleanNewModuleTitleOrThrow(input.newModuleTitle) : null;
    const slug = slugify(textField(input.slug, "Web address", 160, false) || title);
    const week = typeof input.weekNumber === "string" ? input.weekNumber.trim() : "";
    if (week && !/^\d{1,4}$/.test(week)) throw new Invalid("Lesson number must be a whole number.");
    if (input.status !== "draft" && input.status !== "published") throw new Invalid("Unknown status.");
    if (typeof input.bodyMd !== "string" || input.bodyMd.length > 500_000) throw new Invalid("The lesson is too long.");
    let createdModuleId: string | null = null;
    if (newModuleTitle) {
      const made = await saveModule(null, { trackId, title: newModuleTitle, slug: slugify(newModuleTitle), adminOnly: false });
      if (!made.ok) return made;
      createdModuleId = made.value;
    }
    const moduleId = createdModuleId ?? (input.moduleId ? id(input.moduleId, "module") : null);
    const saved = await saveLesson(input.id ? id(input.id, "lesson") : null, {
      trackId,
      moduleId,
      slug,
      title,
      summary: textField(input.summary, "Summary", 2000, false) || null,
      bodyMd: input.bodyMd,
      weekNumber: week ? Number(week) : null,
      status: input.status,
    });
    if (!saved.ok) {
      // Undo the module made for this lesson, so fixing the lesson and saving again does not clash with it.
      if (createdModuleId) await deleteModule(createdModuleId).catch(() => undefined);
      return saved;
    }
    return { ok: true, value: { lessonId: saved.value.id, moduleId } };
  });
}

function cleanNewModuleTitleOrThrow(raw: string): string {
  try {
    return cleanNewModuleTitle(raw);
  } catch (error) {
    throw new Invalid(error instanceof Error ? error.message : "Give the new module a name.");
  }
}

export async function setLessonStatusAction(lessonId: string, status: LessonStatus): Promise<ActionResult> {
  return attempt(async () => {
    if (status !== "draft" && status !== "published") throw new Invalid("Unknown status.");
    const found = await loadLessonById(id(lessonId, "lesson"));
    if (!found.ok) return { ok: false, message: found.reason === "forbidden" ? "Only an AI Training editor can do that." : "That lesson could not be loaded just now." };
    if (!found.value) return { ok: false, message: "That lesson no longer exists." };
    const saved = await saveLesson(found.value.id, { ...found.value, status });
    return saved.ok ? { ok: true, value: undefined } : saved;
  });
}

export async function deleteLessonAction(lessonId: string): Promise<ActionResult> {
  return attempt(() => deleteLesson(id(lessonId, "lesson")));
}

export async function moveLessonAction(lessonId: string, direction: "up" | "down"): Promise<ActionResult> {
  return attempt(async () => {
    if (direction !== "up" && direction !== "down") throw new Invalid("Unknown direction.");
    return moveLesson(id(lessonId, "lesson"), direction);
  });
}

export async function saveModuleAction(input: { id: string | null; trackId: string; title: string; adminOnly: boolean }): Promise<ActionResult> {
  return attempt(async () => {
    const title = textField(input?.title, "Module name", 300);
    const saved = await saveModule(input.id ? id(input.id, "module") : null, { trackId: id(input.trackId, "track"), title, slug: slugify(title), adminOnly: input.adminOnly === true });
    return saved.ok ? { ok: true, value: undefined } : saved;
  });
}

export async function addTrackAction(title: string): Promise<ActionResult> {
  return attempt(async () => {
    const clean = textField(title, "Track name", 200);
    const saved = await addTrack({ title: clean, slug: slugify(clean) });
    return saved.ok ? { ok: true, value: undefined } : saved;
  });
}

export async function savePageAction(input: { key: string; title: string; bodyMd: string }): Promise<ActionResult> {
  return attempt(async () => {
    if (typeof input?.key !== "string" || !/^[a-z0-9_]{1,60}$/.test(input.key)) throw new Invalid("Unknown page.");
    if (typeof input.bodyMd !== "string" || input.bodyMd.length > 500_000) throw new Invalid("The page is too long.");
    return savePage(input.key, textField(input.title, "Title", 300), input.bodyMd);
  });
}

/**
 * A review; `source` saves it in Ask Sunny / Ask Bubbles, where the submission was made (the person sees it there).
 * `period` (approvals) is the half of the month, or the week, the work is for, which the Hub keeps for every app's tracker.
 */
export async function reviewSubmissionAction(input: { id: string; status: SubmissionStatus; feedback: string; source?: RemoteApp; period?: AssignmentPeriod }): Promise<ActionResult> {
  return attempt(async () => {
    if (!["pending", "approved", "changes_requested"].includes(input?.status)) throw new Invalid("Unknown status.");
    if (input.source !== undefined && !isRemoteApp(input.source)) throw new Invalid("Unknown app.");
    const review = { id: id(input.id, "submission"), status: input.status, feedback: textField(input.feedback, "Feedback", 10_000, false) };
    const period = input.period === undefined ? null : cleanPeriod(input.period);
    const saved = await (input.source ? reviewRemote({ app: input.source, ...review }) : reviewSubmission(review));
    if (!saved.ok || !period) return saved;
    const kept = await setSubmissionPeriod({ app: input.source ?? "hub", id: review.id, period });
    if (kept.ok) return kept;
    // The review itself is saved: show it, and say what is left to do.
    refresh();
    return { ok: false, message: `The review was saved, but not the period it is for. ${kept.message} Open Approved to set it.` };
  });
}

/** Changes the period of work already reviewed; the review stays as it is. */
export async function setSubmissionPeriodAction(input: { id: string; source?: RemoteApp; period: AssignmentPeriod }): Promise<ActionResult> {
  return attempt(async () => {
    if (input?.source !== undefined && !isRemoteApp(input.source)) throw new Invalid("Unknown app.");
    return setSubmissionPeriod({ app: input.source ?? "hub", id: id(input?.id, "submission"), period: cleanPeriod(input?.period) });
  });
}

/** Only a period the tracker already has: from its start through the one today is in. */
function cleanPeriod(value: unknown): AssignmentPeriod {
  const v = (value ?? {}) as { month?: unknown; half?: unknown; week?: unknown };
  const known = (["half", "week"] as const).flatMap((cadence) => periodsThrough(hubToday(), cadence));
  const wanted = v.week !== undefined ? `week|${String(v.week)}` : `${String(v.month)}|${String(v.half)}`;
  const period = known.find((p) => periodKey(p) === wanted);
  if (!period) throw new Invalid("Unknown assignment period.");
  return period;
}

/* ── Assignments (the twice-monthly AI assignment tracker; Pau, 15 Dec 2026) ─────────────────────────────────────── */

const DAY = /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

export async function addAssignmentPeopleAction(input: { names: string; group: string; startDate: string }): Promise<ActionResult<number>> {
  return attempt(async () => {
    const names = String(input?.names ?? "")
      .split("\n")
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (!names.length) throw new Invalid("Type at least one name.");
    if (names.length > 200) throw new Invalid("Add at most 200 names at once.");
    if (names.some((n) => n.length > 200)) throw new Invalid("A name is too long (200 characters at most).");
    const group = String(input?.group ?? "").trim();
    if (group.length > 100) throw new Invalid("The group is too long (100 characters at most).");
    const startDate = String(input?.startDate ?? "").trim();
    if (startDate && !DAY.test(startDate)) throw new Invalid("The start date is not a date.");
    return addAssignmentPeople({ names, group: group || null, startDate: startDate || null });
  });
}

export async function removeAssignmentPersonAction(input: { personId: string }): Promise<ActionResult> {
  return attempt(async () => removeAssignmentPerson(id(input?.personId, "person")));
}

/** Twice a month or weekly, and the day they started. */
export async function setAssignmentPersonAction(input: { personId: string; cadence: Cadence; startDate: string }): Promise<ActionResult> {
  return attempt(async () => {
    if (input?.cadence !== "half" && input?.cadence !== "week") throw new Invalid("Choose twice a month or weekly.");
    const startDate = String(input?.startDate ?? "").trim();
    if (startDate && !DAY.test(startDate)) throw new Invalid("The start date is not a date.");
    return setAssignmentPerson({ id: id(input?.personId, "person"), cadence: input.cadence, startDate: startDate || null });
  });
}

/** Sets one period's mark: "done" (by hand), "extended" (More time, with its dates and approver), or null to clear it. */
export async function setAssignmentMarkAction(input: {
  personId: string;
  period: AssignmentPeriod;
  state: "done" | "extended" | null;
  extension?: { requestedOn: string; dueOn: string; approvedBy: string };
}): Promise<ActionResult> {
  return attempt(async () => {
    const personId = id(input?.personId, "person");
    const period = cleanPeriod(input?.period);
    const state = input?.state ?? null;
    if (state !== null && state !== "done" && state !== "extended") throw new Invalid("Unknown mark.");
    if (state !== "extended") return setAssignmentMark({ personId, period, state });
    const requestedOn = String(input.extension?.requestedOn ?? "").trim();
    const dueOn = String(input.extension?.dueOn ?? "").trim();
    if (!DAY.test(requestedOn)) throw new Invalid("Choose the day the extra time was requested.");
    if (!DAY.test(dueOn) || dueOn <= periodRange(period).end) throw new Invalid("The new due date must be after the original one.");
    return setAssignmentMark({ personId, period, state, extension: { requestedOn, dueOn, approvedBy: textField(input.extension?.approvedBy, "Approved by", 120, false) } });
  });
}
