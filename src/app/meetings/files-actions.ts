"use server";

import { isMeetingKey } from "@/lib/meetings/config";
import { fixtureMode, listMyMeetings } from "@/lib/meetings/data.server";
import { fixtureFiles } from "@/lib/meetings/files.fixture";
import { fail, extensionOf, looksLike, parseNewPath, validateL10Upload, type L10Reply } from "@/lib/meetings/files";
import { finishUpload, openFile, prepareUpload, type Ctx, type FilesClient, type Opened, type Prepared } from "@/lib/meetings/files.server";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import type { IssueFile } from "@/lib/meetings/types";

/**
 * Server Functions can be called directly, so each one re-checks the meeting and the person's role (the bucket checks again).
 */
async function context(key: unknown): Promise<L10Reply<Ctx>> {
  if (typeof key !== "string" || !isMeetingKey(key)) return fail("validation", "Unknown meeting.");
  const mine = await listMyMeetings();
  if (!mine.ok) return fail("unavailable", "The meetings database is not connected, so files cannot be used here.");
  if (!mine.meetings.some((m) => m.key === key)) return fail("forbidden", "You do not have access to this meeting.");
  if (fixtureMode()) return { ok: true, data: { client: null, fixture: true } };
  const config = supabaseConfig(process.env);
  if (!config) return fail("unavailable", "The meetings database is not connected, so files cannot be used here.");
  const client = (await createRequestClient(config)) as unknown as FilesClient;
  return { ok: true, data: { client, fixture: false } };
}

export async function prepareL10Upload(input: { key: string; issueId: string; name: string; size: number }): Promise<L10Reply<Prepared>> {
  const c = await context(input?.key);
  return c.ok ? prepareUpload(c.data, input) : c;
}

export async function finishL10Upload(input: { key: string; issueId: string; path: string; name: string }): Promise<L10Reply<IssueFile>> {
  const c = await context(input?.key);
  return c.ok ? finishUpload(c.data, input) : c;
}

export async function openL10File(input: { key: string; path: string; name?: string }): Promise<L10Reply<Opened>> {
  const c = await context(input?.key);
  return c.ok ? openFile(c.data, input) : c;
}

/** Fixture mode only: puts the bytes in the fake in-memory store (refused anywhere else). */
export async function putFixtureL10File(form: FormData): Promise<L10Reply<{ path: string }>> {
  if (!fixtureMode()) return fail("unavailable", "File storage is not available here. Nothing was uploaded.");
  const path = form.get("path");
  const file = form.get("file");
  const parsed = parseNewPath(path);
  if (!parsed || !(file instanceof Blob)) return fail("validation", "That file could not be read.");
  const c = await context(parsed.key);
  if (!c.ok) return c;
  const bad = validateL10Upload(`x.${parsed.ext}`, file.size);
  if (bad) return { ok: false, error: bad };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLike(extensionOf(`x.${parsed.ext}`) as string, bytes.slice(0, 16))) return fail("validation", "The file does not look like its type.");
  fixtureFiles().set(path as string, { bytes, mime: file.type || "application/octet-stream" });
  return { ok: true, data: { path: path as string } };
}
