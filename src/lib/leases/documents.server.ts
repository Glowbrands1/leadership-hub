import "server-only";

import {
  SESSION_EXPIRED_MESSAGE,
  isUuid,
  mapRpcError,
  type DbError,
  type EditError,
  type Reply,
} from "../salon/edit";
import { looksLike } from "../salon/files";
import {
  LEASE_STORES,
  validateLeaseUpload,
  type LeaseDocumentsData,
} from "./documents";

/**
 * Uploads to the BCS lease documents (Leases → BCS Lease Book → Lease documents), as the signed-in person. Same flow as
 * Salon Details files: the browser sends the PDF straight to the private 'bcs-lease-documents' bucket with a one-time
 * address, then the database records it (public.bcs_lease_register_document reads size and type from the stored
 * object). The database decides who may read (salon/reporting viewers, hub admins) and who may upload or remove (hub
 * admins). Never uses a service key. Migration: supabase/migrations/20261210120000_bcs_lease_documents.sql.
 */
export const LEASE_BUCKET = "bcs-lease-documents";
const SIGNED_URL_SECONDS = 300;

/** The parts of a Supabase client used here, so tests can supply a stand-in. */
export interface LeaseDocsClient {
  auth: { getUser(): PromiseLike<{ data: { user: unknown } }> };
  rpc(
    fn: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: DbError | null }>;
  storage?: {
    from(bucket: string): {
      createSignedUploadUrl(
        path: string,
      ): PromiseLike<{
        data: { signedUrl: string; token: string; path: string } | null;
        error: { message: string } | null;
      }>;
      createSignedUrl(
        path: string,
        expiresIn: number,
        options?: { download?: string | boolean },
      ): PromiseLike<{
        data: { signedUrl: string } | null;
        error: { message: string } | null;
      }>;
    };
  };
}

export interface PreparedLeaseUpload {
  path: string;
  signedUrl: string;
  token: string;
}

const unreadable: { ok: false; error: EditError } = {
  ok: false,
  error: {
    kind: "validation",
    message: "That request could not be read. Reload the page and try again.",
  },
};
const noStorage: { ok: false; error: EditError } = {
  ok: false,
  error: {
    kind: "unavailable",
    message: "File storage is not available here. Nothing was uploaded.",
  },
};
const goodStore = (s: unknown): s is string =>
  typeof s === "string" && (LEASE_STORES as readonly string[]).includes(s);
const PATH =
  /^[a-z-]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/;

function mapError(error: DbError | null | undefined): EditError {
  if (error?.code === "42501")
    return {
      kind: "forbidden",
      message: "Only hub admins can add or remove lease documents.",
    };
  if (error?.code === "SL404")
    return {
      kind: "gone",
      message: "That document no longer exists. Reload the page.",
    };
  return mapRpcError(error);
}

async function signedIn(client: LeaseDocsClient): Promise<boolean> {
  const {
    data: { user },
  } = await client.auth.getUser();
  return !!user;
}

async function call(
  client: LeaseDocsClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<Reply<unknown>> {
  try {
    if (!(await signedIn(client)))
      return {
        ok: false,
        error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE },
      };
    const { data, error } = await client.rpc(fn, args);
    if (error) return { ok: false, error: mapError(error) };
    return { ok: true, data };
  } catch (e) {
    return {
      ok: false,
      error: mapRpcError({
        code: "",
        message: e instanceof Error ? e.message : "",
      }),
    };
  }
}

/** Every document on file, and whether this person may upload. */
export async function applyLeaseDocList(
  client: LeaseDocsClient,
): Promise<Reply<LeaseDocumentsData>> {
  const r = await call(client, "bcs_lease_documents", {});
  if (!r.ok) return r;
  const d = r.data as Partial<LeaseDocumentsData> | null;
  if (!d || !Array.isArray(d.documents))
    return {
      ok: false,
      error: mapRpcError({ code: "", message: "unexpected reply" }),
    };
  return {
    ok: true,
    data: { canUpload: d.canUpload === true, documents: d.documents },
  };
}

/** Step 1: a one-time upload address for <store>/<uuid>.pdf. */
export async function applyLeaseDocPrepare(
  client: LeaseDocsClient,
  input: { store: unknown; name: unknown; size: unknown },
): Promise<Reply<PreparedLeaseUpload>> {
  const { store, name, size } = (input ?? {}) as {
    store?: unknown;
    name?: unknown;
    size?: unknown;
  };
  if (!goodStore(store)) return unreadable;
  const bad = validateLeaseUpload(name, size);
  if (bad) return { ok: false, error: bad };
  if (!client.storage) return noStorage;
  try {
    if (!(await signedIn(client)))
      return {
        ok: false,
        error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE },
      };
    const path = `${store}/${crypto.randomUUID()}.pdf`;
    const { data, error } = await client.storage
      .from(LEASE_BUCKET)
      .createSignedUploadUrl(path);
    if (error || !data) {
      if (
        /row-level security|not authorized|unauthorized|403/i.test(
          error?.message ?? "",
        )
      )
        return {
          ok: false,
          error: {
            kind: "forbidden",
            message: "Only hub admins can add lease documents.",
          },
        };
      if (/jwt|expired/i.test(error?.message ?? ""))
        return {
          ok: false,
          error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE },
        };
      return {
        ok: false,
        error: {
          kind: "unavailable",
          message:
            "The file could not be uploaded. Nothing was saved; try again in a moment.",
        },
      };
    }
    return {
      ok: true,
      data: { path, signedUrl: data.signedUrl, token: data.token },
    };
  } catch {
    return { ok: false, error: mapRpcError({ code: "", message: "" }) };
  }
}

type RangeFetch = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{ ok: boolean; arrayBuffer(): Promise<ArrayBuffer> }>;

/** Step 2, after the browser uploaded: the stored file must start like a PDF, then it is recorded. */
export async function applyLeaseDocFinish(
  client: LeaseDocsClient,
  input: { store: unknown; path: unknown; name: unknown },
  fetcher: RangeFetch = fetch as unknown as RangeFetch,
): Promise<Reply<{ id: string }>> {
  const { store, path, name } = (input ?? {}) as {
    store?: unknown;
    path?: unknown;
    name?: unknown;
  };
  if (
    !goodStore(store) ||
    typeof path !== "string" ||
    !PATH.test(path) ||
    !path.startsWith(`${store}/`)
  )
    return unreadable;
  const bad = validateLeaseUpload(name, 1);
  if (bad) return { ok: false, error: bad };
  if (!client.storage) return noStorage;
  try {
    if (!(await signedIn(client)))
      return {
        ok: false,
        error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE },
      };
    const signed = await client.storage
      .from(LEASE_BUCKET)
      .createSignedUrl(path, 60);
    if (signed.error || !signed.data)
      return {
        ok: false,
        error: {
          kind: "validation",
          message: "The file was not received. Try again.",
        },
      };
    const res = await fetcher(signed.data.signedUrl, {
      headers: { Range: "bytes=0-15" },
    });
    if (!res.ok)
      return {
        ok: false,
        error: {
          kind: "validation",
          message: "The file was not received. Try again.",
        },
      };
    const head = new Uint8Array(await res.arrayBuffer()).slice(0, 16);
    if (!looksLike("pdf", head))
      return {
        ok: false,
        error: {
          kind: "validation",
          message: "The file does not look like a real PDF",
        },
      };
    const r = await call(client, "bcs_lease_register_document", {
      p_store: store,
      p_path: path,
      p_name: (name as string).trim(),
    });
    if (!r.ok) return r;
    const id = (r.data as { id?: unknown } | null)?.id;
    return typeof id === "string"
      ? { ok: true, data: { id } }
      : {
          ok: false,
          error: mapRpcError({ code: "", message: "unexpected reply" }),
        };
  } catch (e) {
    return {
      ok: false,
      error: mapRpcError({
        code: "",
        message: e instanceof Error ? e.message : "",
      }),
    };
  }
}

export async function applyLeaseDocRemove(
  client: LeaseDocsClient,
  input: { id: unknown; expectedVersion: unknown },
): Promise<Reply<null>> {
  const { id, expectedVersion } = (input ?? {}) as {
    id?: unknown;
    expectedVersion?: unknown;
  };
  if (
    !isUuid(id) ||
    !Number.isInteger(expectedVersion) ||
    (expectedVersion as number) < 1
  )
    return unreadable;
  const r = await call(client, "bcs_lease_remove_document", {
    p_id: id,
    p_expected_version: expectedVersion,
  });
  return r.ok ? { ok: true, data: null } : r;
}

/** A link that works for five minutes and opens the PDF inline (for the preview). */
export async function applyLeaseDocUrl(
  client: LeaseDocsClient,
  input: { id: unknown },
): Promise<Reply<{ url: string }>> {
  const { id } = (input ?? {}) as { id?: unknown };
  if (!isUuid(id)) return unreadable;
  if (!client.storage) return noStorage;
  const found = await call(client, "bcs_lease_document_path", { p_id: id });
  if (!found.ok) return found;
  const f = found.data as { path?: unknown } | null;
  if (!f || typeof f.path !== "string")
    return {
      ok: false,
      error: mapRpcError({ code: "", message: "unexpected reply" }),
    };
  try {
    const { data, error } = await client.storage
      .from(LEASE_BUCKET)
      .createSignedUrl(f.path, SIGNED_URL_SECONDS);
    if (error || !data)
      return {
        ok: false,
        error: {
          kind: "unavailable",
          message: "The document could not be opened. Try again in a moment.",
        },
      };
    return { ok: true, data: { url: data.signedUrl } };
  } catch {
    return {
      ok: false,
      error: {
        kind: "unavailable",
        message: "The document could not be opened. Try again in a moment.",
      },
    };
  }
}
