"use server";

import type { Reply } from "@/lib/salon/edit";
import type { LeaseDocumentsData } from "@/lib/leases/documents";
import {
  applyLeaseDocFinish,
  applyLeaseDocList,
  applyLeaseDocPrepare,
  applyLeaseDocRemove,
  applyLeaseDocUrl,
  type LeaseDocsClient,
  type PreparedLeaseUpload,
} from "@/lib/leases/documents.server";
import {
  createRequestClient,
  supabaseConfig,
} from "@/lib/salon/supabase.server";

/**
 * BCS lease documents (Leases → BCS Lease Book → Lease documents). Every call runs as the signed-in person; the
 * database decides who may read, upload and remove. Anyone can POST to a Server Action, so nothing here relies on the
 * page having hidden the upload button.
 */
const NOT_ON = {
  ok: false,
  error: {
    kind: "unavailable",
    message: "Uploads are not turned on in this environment.",
  },
} as const;

async function clientFor(): Promise<LeaseDocsClient | null> {
  const config = supabaseConfig(process.env);
  if (process.env.SALON_DATA_SOURCE !== "supabase" || !config) return null;
  return (await createRequestClient(config)) as unknown as LeaseDocsClient;
}

async function withClient<T>(
  apply: (client: LeaseDocsClient) => Promise<Reply<T>>,
): Promise<Reply<T>> {
  const client = await clientFor();
  return client ? apply(client) : NOT_ON;
}

export async function listLeaseDocuments(): Promise<Reply<LeaseDocumentsData>> {
  return withClient((client) => applyLeaseDocList(client));
}

export async function prepareLeaseUpload(input: {
  store: string;
  name: string;
  size: number;
}): Promise<Reply<PreparedLeaseUpload>> {
  return withClient((client) => applyLeaseDocPrepare(client, input));
}

export async function finishLeaseUpload(input: {
  store: string;
  path: string;
  name: string;
}): Promise<Reply<{ id: string }>> {
  return withClient((client) => applyLeaseDocFinish(client, input));
}

export async function removeLeaseDocument(input: {
  id: string;
  expectedVersion: number;
}): Promise<Reply<null>> {
  return withClient((client) => applyLeaseDocRemove(client, input));
}

export async function leaseDocumentUrl(input: {
  id: string;
}): Promise<Reply<{ url: string }>> {
  return withClient((client) => applyLeaseDocUrl(client, input));
}
