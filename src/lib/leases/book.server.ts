import "server-only";

import { LEASE_BOOK, type LeaseBookData } from "../data/lease-book";
import type { DbError } from "../salon/edit";
import { createRequestClient, supabaseConfig } from "../salon/supabase.server";

/**
 * The BCS Lease Book as the signed-in person may read it: the latest approved version in the database
 * (public.bcs_lease_book_load), or the copy built into the app while no update has been approved yet, or when the
 * database is not connected / the person may not read it. version 0 means the built-in copy.
 */
export interface LoadedLeaseBook {
  book: LeaseBookData;
  version: number;
  updatedAt: string | null;
}

export interface LeaseBookClient {
  rpc(
    fn: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: DbError | null }>;
}

const BUILT_IN: LoadedLeaseBook = {
  book: LEASE_BOOK,
  version: 0,
  updatedAt: null,
};

function looksLikeBook(d: unknown): d is LeaseBookData {
  const b = d as Partial<LeaseBookData> | null;
  return (
    !!b &&
    Array.isArray(b.order) &&
    !!b.stores &&
    typeof b.stores === "object" &&
    !!b.abstracts &&
    Array.isArray(b.dims)
  );
}

export async function loadLeaseBookWith(
  client: LeaseBookClient,
): Promise<LoadedLeaseBook> {
  try {
    const { data, error } = await client.rpc("bcs_lease_book_load", {});
    if (error || !data) return BUILT_IN;
    const r = data as {
      doc?: unknown;
      version?: unknown;
      updated_at?: unknown;
    };
    if (!looksLikeBook(r.doc) || typeof r.version !== "number") return BUILT_IN;
    return {
      book: r.doc,
      version: r.version,
      updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
    };
  } catch {
    return BUILT_IN;
  }
}

export async function loadLeaseBook(): Promise<LoadedLeaseBook> {
  const config = supabaseConfig(process.env);
  if (process.env.SALON_DATA_SOURCE !== "supabase" || !config) return BUILT_IN;
  return loadLeaseBookWith(
    (await createRequestClient(config)) as unknown as LeaseBookClient,
  );
}
