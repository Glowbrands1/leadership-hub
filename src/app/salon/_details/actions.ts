"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import type { EditResult, HistoryData, RemovedRecord, Reply } from "@/lib/salon/edit";
import type { FileHistoryEntry, SalonFile } from "@/lib/salon/files";
import type { ImportBatch, ImportPreview } from "@/lib/salon/import";
import { applyRebuildPreview, applySourcePrepare, type PreparedSource } from "@/lib/salon/import.server";
import { applyImportApply, applyImportList, applyImportPreview, applyImportUndo, type ImportApplyResult } from "@/lib/salon/import.server";
import {
  applyAddHvacUnit,
  applyBedAdd,
  applyBedRemove,
  applyBedUpdate,
  applyFileHistory,
  applyFileList,
  applyFileRemove,
  applyFileRestore,
  applyFileFinish,
  applyFilePrepare,
  applyFileUrl,
  applyHistory,
  applyHvacUpdate,
  applyRemoveHvacUnit,
  applyResolveDiscrepancy,
  applyUpdateSetting,
  applyRowAdd,
  applyRowRemove,
  applyRowUpdate,
  applyRemovedRecords,
  applyRestoreRecord,
  applyRestoreValue,
  applyRevertToSource,
  applySalonUpdate,
  type AddHvacInput,
  type DiscrepancyActionInput,
  type SettingInput,
  type BedAddInput,
  type BedUpdateInput,
  type HistoryInput,
  type HvacUpdateInput,
  type RemoveHvacInput,
  type RemovedInput,
  type RestoreRecordInput,
  type RestoreValueInput,
  type RowAddInput,
  type RowRemoveInput,
  type PreparedUpload,
  type RowUpdateInput,
  type RevertInput,
  type SalonEditClient,
  type SalonUpdateInput,
} from "@/lib/salon/edit.server";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

/**
 * Saves and reads for Salon Details editing. Every call runs as the signed-in person
 * through a database function; the role, version and value checks are the database's.
 * Anyone can POST to a Server Action, so nothing here relies on the page having hidden
 * the controls.
 *
 * After a save, refresh() re-renders the page with fresh data (it reads the database on
 * every request, nothing is cached), so a saved change, or the newer version behind a
 * conflict, shows straight away.
 */
const NOT_ON = { ok: false, error: { kind: "forbidden", message: "Editing is not turned on in this environment." } } as const;

async function clientFor(): Promise<SalonEditClient | null> {
  const config = supabaseConfig(process.env);
  if (process.env.SALON_DATA_SOURCE !== "supabase" || !config) return null;
  return (await createRequestClient(config)) as unknown as SalonEditClient;
}

async function save(apply: (client: SalonEditClient) => Promise<EditResult>): Promise<EditResult> {
  const client = await clientFor();
  if (!client) return NOT_ON;
  const result = await apply(client);
  if (result.ok || result.error.kind === "conflict") refresh();
  return result;
}

async function read<T>(apply: (client: SalonEditClient) => Promise<Reply<T>>): Promise<Reply<T>> {
  const client = await clientFor();
  return client ? apply(client) : NOT_ON;
}

export async function updateHvacUnit(input: HvacUpdateInput): Promise<EditResult> {
  return save((client) => applyHvacUpdate(client, input));
}

export async function updateSalon(input: SalonUpdateInput): Promise<EditResult> {
  return save((client) => applySalonUpdate(client, input));
}

export async function addHvacUnit(input: AddHvacInput): Promise<EditResult> {
  return save((client) => applyAddHvacUnit(client, input));
}

export async function removeHvacUnit(input: RemoveHvacInput): Promise<EditResult> {
  return save((client) => applyRemoveHvacUnit(client, input));
}

/** A restore is a new edit: it goes through the same role, version and value rules. */
export async function restoreValue(input: RestoreValueInput): Promise<EditResult> {
  return save((client) => applyRestoreValue(client, input));
}

export async function revertToSource(input: RevertInput): Promise<EditResult> {
  return save((client) => applyRevertToSource(client, input));
}

export async function restoreRecord(input: RestoreRecordInput): Promise<EditResult> {
  return save((client) => applyRestoreRecord(client, input));
}

export async function getHistory(input: HistoryInput): Promise<Reply<HistoryData>> {
  return read((client) => applyHistory(client, input));
}

export async function getRemovedRecords(input: RemovedInput): Promise<Reply<RemovedRecord[]>> {
  return read((client) => applyRemovedRecords(client, input));
}

export async function updateBed(input: BedUpdateInput): Promise<EditResult> {
  return save((client) => applyBedUpdate(client, input));
}

export async function addBed(input: BedAddInput): Promise<EditResult> {
  return save((client) => applyBedAdd(client, input));
}

export async function removeBed(input: RemoveHvacInput): Promise<EditResult> {
  return save((client) => applyBedRemove(client, input));
}

/** Fixtures, doors and legend items (kind says which). */
export async function updateRow(input: RowUpdateInput): Promise<EditResult> {
  return save((client) => applyRowUpdate(client, input));
}

export async function addRow(input: RowAddInput): Promise<EditResult> {
  return save((client) => applyRowAdd(client, input));
}

export async function removeRow(input: RowRemoveInput): Promise<EditResult> {
  return save((client) => applyRowRemove(client, input));
}

/** Confirm newer / Keep original / Mark disputed / Reopen, each with a required note. */
export async function resolveDiscrepancy(input: DiscrepancyActionInput): Promise<EditResult> {
  return save((client) => applyResolveDiscrepancy(client, input));
}

/** Administrators only (the database checks). */
export async function updateSetting(input: SettingInput): Promise<EditResult> {
  return save((client) => applyUpdateSetting(client, input));
}

// ---- Documents -------------------------------------------------------------------------------------------------
// Uploads: this side only issues the one-time address and registers the result (the file itself goes from the browser
// straight to Storage; a serverless request body is capped at 4.5 MB). They change no part of the
// dataset, so there is no refresh(): the file list on the page reloads itself.

async function act(apply: (client: SalonEditClient) => Promise<EditResult>): Promise<EditResult> {
  const client = await clientFor();
  return client ? apply(client) : NOT_ON;
}

/** Step 1: checks the name and size and returns a one-time address for the browser to upload to. */
export async function prepareUpload(input: { code: string; name: string; size: number }): Promise<Reply<PreparedUpload>> {
  return read((client) => applyFilePrepare(client, input));
}

/** Step 2: after the browser's upload, checks the stored file's first bytes and registers it. */
export async function finishUpload(input: { code: string; path: string; name: string }): Promise<EditResult> {
  return act((client) => applyFileFinish(client, input));
}

export async function listFiles(input: { code: string; removed?: boolean }): Promise<Reply<SalonFile[]>> {
  return read((client) => applyFileList(client, input));
}

export async function fileHistory(input: { code: string }): Promise<Reply<FileHistoryEntry[]>> {
  return read((client) => applyFileHistory(client, input));
}

export async function removeFile(input: { id: string; expectedVersion: number }): Promise<EditResult> {
  return act((client) => applyFileRemove(client, input));
}

export async function restoreFile(input: { id: string; expectedVersion: number }): Promise<EditResult> {
  return act((client) => applyFileRestore(client, input));
}

export async function fileUrl(input: { id: string }): Promise<Reply<{ url: string }>> {
  return read((client) => applyFileUrl(client, input));
}

// ---- Upload-to-rebuild (administrators; the database checks the role) ----------------------------------------------

/** The dry run of an uploaded dataset (the text of the file the source parser wrote). */
export async function previewImport(input: { text: string }): Promise<Reply<ImportPreview>> {
  return read((client) => applyImportPreview(client, input));
}

/** Applies a reviewed import as one batch; refresh() re-renders the page with the new data. */
export async function applyImport(input: { review: string; choices: unknown; note: string }): Promise<Reply<ImportApplyResult>> {
  const client = await clientFor();
  if (!client) return NOT_ON;
  const result = await applyImportApply(client, input);
  if (result.ok) refresh();
  return result;
}

export async function undoImport(input: { batch: string; onlyUntouched?: boolean }): Promise<Reply<{ batch: string; undone: number; skipped: number }>> {
  const client = await clientFor();
  if (!client) return NOT_ON;
  const result = await applyImportUndo(client, input);
  if (result.ok) refresh();
  return result;
}

export async function listImports(): Promise<Reply<ImportBatch[]>> {
  return read((client) => applyImportList(client));
}

/** Upload addresses for the source files of a rebuild (administrators). */
export async function prepareSourceUploads(input: { files: { name: string; size: number }[] }): Promise<Reply<PreparedSource[]>> {
  return read((client) => applySourcePrepare(client, input));
}

/** Parses the uploaded source files (Python function) and reviews the result like an uploaded dataset. */
export async function rebuildPreview(input: { paths: string[] }): Promise<Reply<ImportPreview>> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return read((client) => applyRebuildPreview(client, { paths: input.paths, origin: `${proto}://${host}` }));
}
