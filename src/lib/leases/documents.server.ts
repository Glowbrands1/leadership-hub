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
import type { BookOption, LeaseBookData } from "../data/lease-book";
import { loadLeaseBookWith } from "./book.server";
import {
  applyChanges,
  normalizeChanges,
  type LeaseChange,
  type RawChange,
} from "./sync";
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
      createSignedUploadUrl(path: string): PromiseLike<{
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

// ---- Keeping the lease book in sync with the documents ---------------------------------------------------------

export interface LeaseProposal {
  id: string;
  store: string;
  documentId: string | null;
  document: string;
  summary: string;
  changes: LeaseChange[];
  created_at?: string;
}

export interface AnalyzeDeps {
  today: string;
  extract: (input: {
    book: LeaseBookData;
    store: string;
    documentName: string;
    pdf: Uint8Array;
    today: string;
  }) => Promise<{
    documentKind: string;
    summary: string;
    changes: RawChange[];
  }>;
  fetchBytes?: (url: string) => Promise<Uint8Array>;
}

const defaultFetchBytes = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

/**
 * Has Claude read an uploaded document and records what it would change in the lease book, as a pending proposal.
 * Hub admins only (checked before any AI call, and again by the database when the proposal is saved).
 */
export async function applyLeaseAnalyze(
  client: LeaseDocsClient,
  input: { id: unknown },
  deps: AnalyzeDeps,
): Promise<Reply<LeaseProposal>> {
  const { id } = (input ?? {}) as { id?: unknown };
  if (!isUuid(id)) return unreadable;
  if (!client.storage) return noStorage;
  const list = await applyLeaseDocList(client);
  if (!list.ok) return list;
  if (!list.data.canUpload)
    return {
      ok: false,
      error: {
        kind: "forbidden",
        message: "Only hub admins can check documents for changes.",
      },
    };
  const found = await call(client, "bcs_lease_document_path", { p_id: id });
  if (!found.ok) return found;
  const f = found.data as { path?: unknown; name?: unknown } | null;
  if (
    !f ||
    typeof f.path !== "string" ||
    typeof f.name !== "string" ||
    !PATH.test(f.path)
  )
    return {
      ok: false,
      error: mapRpcError({ code: "", message: "unexpected reply" }),
    };
  const store = f.path.split("/")[0];
  const documentName = f.name;
  try {
    const signed = await client.storage
      .from(LEASE_BUCKET)
      .createSignedUrl(f.path, 120);
    if (signed.error || !signed.data)
      return {
        ok: false,
        error: {
          kind: "unavailable",
          message: "The document could not be read. Try again in a moment.",
        },
      };
    const pdf = await (deps.fetchBytes ?? defaultFetchBytes)(
      signed.data.signedUrl,
    );
    const { book } = await loadLeaseBookWith(client);
    if (!book.stores[store])
      return {
        ok: false,
        error: {
          kind: "validation",
          message: "This store is not in the lease book.",
        },
      };
    let extraction;
    try {
      extraction = await deps.extract({
        book,
        store,
        documentName,
        pdf,
        today: deps.today,
      });
    } catch (e) {
      const notOn = e instanceof Error && e.message === "not_configured";
      return {
        ok: false,
        error: {
          kind: "unavailable",
          message: notOn
            ? "Reading documents with AI is not set up on this deployment."
            : "The document could not be read by the AI just now. Try again in a minute.",
        },
      };
    }
    const changes = normalizeChanges(book, store, extraction.changes ?? []);
    const summary = [extraction.documentKind, extraction.summary]
      .filter(Boolean)
      .join(": ")
      .slice(0, 2000);
    // Nothing to change: no pending update is recorded.
    if (changes.length === 0)
      return {
        ok: true,
        data: {
          id: "",
          store,
          documentId: id,
          document: documentName,
          summary,
          changes,
        },
      };
    const saved = await call(client, "bcs_lease_book_propose", {
      p_store: store,
      p_document: id,
      p_document_name: documentName,
      p_summary: summary,
      p_changes: changes,
    });
    if (!saved.ok) return saved;
    const pid = (saved.data as { id?: unknown } | null)?.id;
    if (typeof pid !== "string")
      return {
        ok: false,
        error: mapRpcError({ code: "", message: "unexpected reply" }),
      };
    return {
      ok: true,
      data: {
        id: pid,
        store,
        documentId: id,
        document: documentName,
        summary,
        changes,
      },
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

export async function applyLeaseProposals(
  client: LeaseDocsClient,
): Promise<Reply<LeaseProposal[]>> {
  const r = await call(client, "bcs_lease_book_proposals", {});
  if (!r.ok) return r;
  return Array.isArray(r.data)
    ? { ok: true, data: r.data as LeaseProposal[] }
    : {
        ok: false,
        error: mapRpcError({ code: "", message: "unexpected reply" }),
      };
}

/** Applies the chosen changes of a pending proposal to the latest book and saves it as a new version. */
export async function applyLeaseApprove(
  client: LeaseDocsClient,
  input: { id: unknown; fields: unknown },
  today: string,
): Promise<Reply<{ version: number }>> {
  const { id, fields } = (input ?? {}) as { id?: unknown; fields?: unknown };
  if (
    !isUuid(id) ||
    !Array.isArray(fields) ||
    fields.some((f) => typeof f !== "string")
  )
    return unreadable;
  const pending = await applyLeaseProposals(client);
  if (!pending.ok) return pending;
  const p = pending.data.find((x) => x.id === id);
  if (!p)
    return {
      ok: false,
      error: {
        kind: "gone",
        message:
          "That update was already approved or rejected. Reload the page.",
      },
    };
  const chosen = (p.changes ?? []).filter((c) =>
    (fields as string[]).includes(c.field),
  );
  if (chosen.length === 0)
    return {
      ok: false,
      error: {
        kind: "validation",
        message: "Pick at least one change to approve, or reject the update.",
      },
    };
  const { book, version } = await loadLeaseBookWith(client);
  // Re-check against the book as it is now (another update may have landed since the proposal was made).
  const fresh = normalizeChanges(
    book,
    p.store,
    chosen.map((c) => toRaw(c)),
  );
  const next = applyChanges(book, p.store, fresh.length ? fresh : chosen, {
    document: p.document,
    today,
  });
  const note = `Approved from "${p.document}": ${chosen.map((c) => c.label).join(", ")}`;
  const r = await call(client, "bcs_lease_book_save", {
    p_expected_version: version,
    p_doc: next,
    p_note: note,
    p_proposal: id,
  });
  if (!r.ok) return r;
  const v = (r.data as { version?: unknown } | null)?.version;
  return typeof v === "number"
    ? { ok: true, data: { version: v } }
    : {
        ok: false,
        error: mapRpcError({ code: "", message: "unexpected reply" }),
      };
}

export async function applyLeaseReject(
  client: LeaseDocsClient,
  input: { id: unknown },
): Promise<Reply<null>> {
  const { id } = (input ?? {}) as { id?: unknown };
  if (!isUuid(id)) return unreadable;
  const r = await call(client, "bcs_lease_book_reject", { p_id: id });
  return r.ok ? { ok: true, data: null } : r;
}

/** A stored change back into the shape Claude returns, so it can be checked again. */
function toRaw(c: LeaseChange): RawChange {
  const v = c.proposed;
  if (c.field === "options")
    return {
      field: c.field,
      options: ((v as BookOption[]) ?? []).map((o) => ({
        start: o.s,
        end: o.e,
        rentPerSqFt: o.psf,
        monthlyRent: o.mo,
        note: o.note,
      })),
      page: c.page,
      reason: c.reason,
    };
  if (c.field === "step") {
    const s = v as { date: string; psf: number; mo: number } | null;
    return {
      field: c.field,
      step: s ? { date: s.date, rentPerSqFt: s.psf, monthlyRent: s.mo } : null,
      page: c.page,
      reason: c.reason,
    };
  }
  return {
    field: c.field,
    value: v as string | number | null,
    page: c.page,
    reason: c.reason,
  };
}
