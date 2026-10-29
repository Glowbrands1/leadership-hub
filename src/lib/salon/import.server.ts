import "server-only";

import { SESSION_EXPIRED_MESSAGE, isUuid, type DbError, type EditError, type Reply } from "./edit";
import type { SalonEditClient } from "./edit.server";
import { IMPORT_MAX_TEXT, validateCandidateText, type ImportBatch, type ImportChoices, type ImportPreview } from "./import";

const unreadable: { ok: false; error: EditError } = { ok: false, error: { kind: "validation", message: "That request could not be read. Reload the page and try again." } };

/** The database's own words for an import (a stale review, an undecided conflict, a changed record) are shown as they are. */
function importError(error: DbError | null | undefined): EditError {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  if (code === "22023") return { kind: "validation", message };
  if (code === "SL409") return { kind: "conflict", message };
  if (code === "SL404") return { kind: "gone", message };
  if (code === "42501") return { kind: "forbidden", message: "Only a Leadership Hub administrator can import source data." };
  if (code === "PGRST301" || code === "PGRST303" || /jwt/i.test(message)) return { kind: "signin", message: SESSION_EXPIRED_MESSAGE };
  return { kind: "unavailable", message: "Could not reach the database. Nothing was changed; try again in a moment." };
}

async function call<T>(client: SalonEditClient, fn: string, args: Record<string, unknown>): Promise<Reply<T>> {
  try {
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return { ok: false, error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE } };
    const { data, error } = await client.rpc(fn, args);
    if (error) return { ok: false, error: importError(error) };
    return { ok: true, data: data as T };
  } catch (e) {
    return { ok: false, error: importError({ code: "", message: e instanceof Error ? e.message : "" }) };
  }
}

/** The dry run: the database compares the uploaded dataset with what the Hub holds and keeps the review. */
export async function applyImportPreview(client: SalonEditClient, input: { text: unknown }): Promise<Reply<ImportPreview>> {
  const { text } = (input ?? {}) as { text?: unknown };
  if (typeof text !== "string") return unreadable;
  const bad = validateCandidateText(text);
  if (bad) return { ok: false, error: bad };
  if (text.length > IMPORT_MAX_TEXT) return unreadable;
  const r = await call<ImportPreview>(client, "salon_import_preview", { p_candidate: JSON.parse(text) });
  if (!r.ok) return r;
  const d = r.data;
  return d && typeof d.review === "string" && Array.isArray(d.items) && d.summary ? r : { ok: false, error: importError({ code: "", message: "unexpected reply" }) };
}

const goodChoices = (c: unknown): c is ImportChoices =>
  !!c &&
  typeof c === "object" &&
  !Array.isArray(c) &&
  Object.entries(c as Record<string, unknown>).every(([k, v]) => k.length <= 300 && (v === "skip" || v === "hub" || v === "source" || (!!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((s) => s === "hub" || s === "source"))));

export interface ImportApplyResult {
  batch: string;
  changes: Record<string, Partial<Record<string, number>>>;
}

/** Applies the review as one batch. The database recomputes it and refuses a review that is out of date. */
export async function applyImportApply(client: SalonEditClient, input: { review: unknown; choices: unknown; note: unknown }): Promise<Reply<ImportApplyResult>> {
  const { review, choices, note } = (input ?? {}) as { review?: unknown; choices?: unknown; note?: unknown };
  if (!isUuid(review) || !goodChoices(choices)) return unreadable;
  if (typeof note !== "string" || note.trim() === "") return { ok: false, error: { kind: "validation", message: "note cannot be blank" } };
  if (note.trim().length > 500) return { ok: false, error: { kind: "validation", message: "note is too long (at most 500 characters)" } };
  const r = await call<ImportApplyResult>(client, "salon_import_apply", { p_review: review, p_choices: choices, p_note: note.trim() });
  if (!r.ok) return r;
  return r.data && typeof r.data.batch === "string" ? r : { ok: false, error: importError({ code: "", message: "unexpected reply" }) };
}

export async function applyImportUndo(client: SalonEditClient, input: { batch: unknown; onlyUntouched?: unknown }): Promise<Reply<{ batch: string; undone: number; skipped: number }>> {
  const { batch, onlyUntouched } = (input ?? {}) as { batch?: unknown; onlyUntouched?: unknown };
  if (!isUuid(batch)) return unreadable;
  const r = await call<{ batch: string; undone: number; skipped: number }>(client, "salon_undo_import", { p_batch: batch, p_only_untouched: onlyUntouched === true });
  if (!r.ok) return r;
  return r.data && typeof r.data.undone === "number" ? r : { ok: false, error: importError({ code: "", message: "unexpected reply" }) };
}

export async function applyImportList(client: SalonEditClient): Promise<Reply<ImportBatch[]>> {
  const r = await call<ImportBatch[]>(client, "salon_import_batches", {});
  if (!r.ok) return r;
  return Array.isArray(r.data) ? r : { ok: false, error: importError({ code: "", message: "unexpected reply" }) };
}
