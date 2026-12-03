import "server-only";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isLimitedHubUser } from "@/lib/hub-auth";
import { salonDataBlockedReason } from "./access";
import { decryptDataset, type EncryptedDataset } from "./dataset-crypto";
import sampleDataset from "./sample-dataset.json";
import encryptedDataset from "./salon-dataset.enc.json";
import { createRequestClient, supabaseConfig } from "./supabase.server";
import type { SalonDataset } from "./types";

export type DatasetResult =
  | { status: "ok"; data: SalonDataset; sample?: true }
  | { status: "missing" }
  | { status: "blocked"; reason: string }
  | { status: "invalid"; reason: string }
  | { status: "signin" }
  | { status: "forbidden" };

type Env = Record<string, string | undefined>;

/**
 * Loads the Salon Details dataset for this request.
 *
 * SALON_DATA_SOURCE=sample serves the fictional sample set (tools/salon-import/
 * make_sample.py), which holds no company data and can be shown anywhere.
 * SALON_DATA_SOURCE=encrypted serves Marissa's data from the encrypted copy in the
 * repository, opened with the private key SALON_DATA_PRIVATE_KEY. The page puts it
 * behind the shared password (gate.server.ts) and never shows it when no password
 * is configured. SALON_DATA_ENCRYPTED_FILE points at another encrypted copy (tests).
 * SALON_DATA_SOURCE=supabase reads it from the Leadership Hub database as the
 * signed-in person: the database refuses anyone without the salon_viewer role.
 * Otherwise it reads the private, git-ignored file from make_dataset.py, which
 * exists only on a trusted machine and is never served on Production.
 */
export async function loadSalonDataset(env: Env = process.env): Promise<DatasetResult> {
  if (env.SALON_DATA_SOURCE === "sample") return { status: "ok", data: sampleDataset as unknown as SalonDataset, sample: true };
  if (env.SALON_DATA_SOURCE === "encrypted") {
    const file = env.SALON_DATA_ENCRYPTED_FILE
      ? (JSON.parse(await readFile(/* turbopackIgnore: true */ env.SALON_DATA_ENCRYPTED_FILE, "utf8")) as EncryptedDataset)
      : (encryptedDataset as EncryptedDataset);
    return loadEncrypted(env.SALON_DATA_PRIVATE_KEY, file);
  }
  if (env.SALON_DATA_SOURCE === "supabase") {
    const config = supabaseConfig(env);
    if (!config) return { status: "missing" };
    return loadFromDatabase(await createRequestClient(config));
  }
  return loadFromFile(env);
}

/** The parts of a Supabase client this loader uses, so tests can supply a stand-in. */
export interface SalonDatabaseClient {
  auth: { getUser(): PromiseLike<{ data: { user: unknown } }> };
  rpc(fn: "salon_dataset"): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

export async function loadFromDatabase(client: SalonDatabaseClient): Promise<DatasetResult> {
  // Asks Supabase Auth to confirm the session, rather than trusting the cookie as sent.
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return { status: "signin" };
  const { data, error } = await client.rpc("salon_dataset");
  if (error) {
    return error.code === "42501" ? { status: "forbidden" } : { status: "invalid", reason: "The database did not return the dataset." };
  }
  return checked(data);
}

export interface EditContext {
  canEdit: boolean;
  isAdmin: boolean;
  /** user id -> display name, for "Last edited by". */
  names: Record<string, string>;
}

const NO_EDITING: EditContext = { canEdit: false, isAdmin: false, names: {} };

export interface EditContextClient {
  rpc(fn: "hub_my_roles" | "hub_display_names"): PromiseLike<{ data: unknown; error: unknown }>;
}

/**
 * Whether the signed-in person may edit (an active salon_editor or hub_admin role) and the
 * names to show beside edits. This only decides whether the controls appear; the database
 * checks the role again on every save. If either lookup fails the controls stay hidden.
 */
export async function loadEditContext(env: Env = process.env): Promise<EditContext> {
  if (env.SALON_DATA_SOURCE !== "supabase") return NO_EDITING;
  const config = supabaseConfig(env);
  if (!config) return NO_EDITING;
  return editContextFrom(await createRequestClient(config));
}

export async function editContextFrom(client: EditContextClient): Promise<EditContext> {
  try {
    const [roles, names] = await Promise.all([client.rpc("hub_my_roles"), client.rpc("hub_display_names")]);
    const list = !roles.error && Array.isArray(roles.data) ? (roles.data as unknown[]) : [];
    const roleNames = list.filter((r): r is string => typeof r === "string");
    const known = !names.error && names.data && typeof names.data === "object" && !Array.isArray(names.data) ? (names.data as Record<string, unknown>) : {};
    // The full Hub directory is for admins and leadership. These two groups do not get it; "Last edited by" says "a teammate".
    // A failed role lookup blanks the names too, so the directory is not shown when we cannot tell who is asking.
    const namesOut =
      roles.error || isLimitedHubUser(roleNames)
        ? {}
        : Object.fromEntries(Object.entries(known).filter((e): e is [string, string] => typeof e[1] === "string"));
    return {
      canEdit: list.includes("salon_editor") || list.includes("hub_admin"),
      isAdmin: list.includes("hub_admin"),
      names: namesOut,
    };
  } catch {
    return NO_EDITING;
  }
}

let openedReported = false;

export function loadEncrypted(privateKey: string | undefined, file: EncryptedDataset): DatasetResult {
  if (!privateKey) return { status: "missing" };
  let json: string;
  try {
    json = decryptDataset(file, privateKey);
  } catch (e) {
    console.error(`[salon] encrypted dataset (key ${file.keyId}) could not be opened: ${e instanceof Error ? e.message : "unknown error"}`);
    return { status: "invalid", reason: "The encrypted dataset could not be opened with this environment's key." };
  }
  // Once per server instance: the key fingerprint and a checksum of the content, so a
  // deployment can be checked against encrypt-dataset.mjs's output without showing any data.
  if (!openedReported) {
    openedReported = true;
    console.log(`[salon] encrypted dataset opened: key ${file.keyId}, content ${contentChecksum(json)}`);
  }
  return checked(JSON.parse(json));
}

/** First 16 hex characters of the SHA-256 of the dataset JSON, as encrypt-dataset.mjs prints it. */
export function contentChecksum(json: string): string {
  return createHash("sha256").update(json, "utf8").digest("hex").slice(0, 16);
}

async function loadFromFile(env: Env): Promise<DatasetResult> {
  const blocked = salonDataBlockedReason(env);
  if (blocked) return { status: "blocked", reason: blocked };
  const file = env.SALON_DATA_FILE || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "private", "salon-details.json");
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    return { status: "missing" };
  }
  try {
    return checked(JSON.parse(raw));
  } catch {
    return { status: "invalid", reason: "The dataset file is not valid JSON." };
  }
}

function checked(value: unknown): DatasetResult {
  const data = value as Partial<SalonDataset> | null;
  if (!data || !data.SALONS || !data.MODELS || !data.LEASES || !data.HUB) {
    return { status: "invalid", reason: "The dataset is missing required sections." };
  }
  return { status: "ok", data: data as SalonDataset };
}
