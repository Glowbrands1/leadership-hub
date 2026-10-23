import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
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
 * repository, opened with SALON_DATA_KEY. The page puts it behind the shared
 * password (gate.server.ts) and never shows it when no password is configured.
 * SALON_DATA_SOURCE=supabase reads it from the Leadership Hub database as the
 * signed-in person: the database refuses anyone without the salon_viewer role.
 * Otherwise it reads the private, git-ignored file from make_dataset.py, which
 * exists only on a trusted machine and is never served on Production.
 */
export async function loadSalonDataset(env: Env = process.env): Promise<DatasetResult> {
  if (env.SALON_DATA_SOURCE === "sample") return { status: "ok", data: sampleDataset as unknown as SalonDataset, sample: true };
  if (env.SALON_DATA_SOURCE === "encrypted") return loadEncrypted(env.SALON_DATA_KEY);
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

export function loadEncrypted(key: string | undefined, file: EncryptedDataset = encryptedDataset): DatasetResult {
  if (!key) return { status: "missing" };
  try {
    return checked(JSON.parse(decryptDataset(file, key)));
  } catch {
    return { status: "invalid", reason: "The encrypted dataset could not be opened with this environment's key." };
  }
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
