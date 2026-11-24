import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { validateLeaseUpload } from "./documents";
import {
  applyLeaseDocFinish,
  applyLeaseDocList,
  applyLeaseDocPrepare,
  applyLeaseDocRemove,
  applyLeaseDocUrl,
  type LeaseDocsClient,
} from "./documents.server";

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";

function client(
  opts: {
    user?: boolean;
    rpc?: (
      fn: string,
      args: Record<string, unknown>,
    ) => { data: unknown; error: { code: string; message: string } | null };
    uploadError?: string;
  } = {},
) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const c: LeaseDocsClient = {
    auth: {
      getUser: async () => ({
        data: { user: opts.user === false ? null : { id: "u" } },
      }),
    },
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      return opts.rpc ? opts.rpc(fn, args) : { data: null, error: null };
    },
    storage: {
      from: (bucket) => ({
        createSignedUploadUrl: async (path) =>
          opts.uploadError
            ? { data: null, error: { message: opts.uploadError } }
            : {
                data: {
                  signedUrl: `https://s.test/${bucket}/${path}?u`,
                  token: "t",
                  path,
                },
                error: null,
              },
        createSignedUrl: async (path) => ({
          data: { signedUrl: `https://s.test/${bucket}/${path}?r` },
          error: null,
        }),
      }),
    },
  };
  return { c, calls };
}

describe("validateLeaseUpload", () => {
  it("takes PDFs up to 25 MB with a clean name", () => {
    expect(validateLeaseUpload("Lease.pdf", 1000)).toBeNull();
    expect(validateLeaseUpload("Lease.docx", 1000)?.message).toMatch(
      /Only PDF/,
    );
    expect(validateLeaseUpload("a/b.pdf", 1000)?.message).toMatch(/slashes/);
    expect(validateLeaseUpload("Lease.pdf", 0)?.message).toMatch(/empty/);
    expect(validateLeaseUpload("Lease.pdf", 30_000_000)?.message).toMatch(
      /too large/,
    );
  });
});

describe("lease document uploads", () => {
  it("prepares a one-time address under the store, only for known stores", async () => {
    const { c } = client();
    const r = await applyLeaseDocPrepare(c, {
      store: "bellevue",
      name: "Lease.pdf",
      size: 1000,
    });
    expect(r.ok && r.data.path).toMatch(/^bellevue\/[0-9a-f-]{36}\.pdf$/);
    expect(r.ok && r.data.signedUrl).toContain("bcs-lease-documents/bellevue/");
    expect(
      (
        await applyLeaseDocPrepare(c, {
          store: "../x",
          name: "Lease.pdf",
          size: 1000,
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await applyLeaseDocPrepare(c, {
          store: "bellevue",
          name: "Lease.exe",
          size: 1000,
        })
      ).ok,
    ).toBe(false);
  });

  it("says plainly when the person may not upload or is signed out", async () => {
    const denied = await applyLeaseDocPrepare(
      client({ uploadError: "new row violates row-level security policy" }).c,
      { store: "dodge", name: "L.pdf", size: 5 },
    );
    expect(!denied.ok && denied.error).toMatchObject({
      kind: "forbidden",
      message: "Only hub admins can add lease documents.",
    });
    const out = await applyLeaseDocPrepare(client({ user: false }).c, {
      store: "dodge",
      name: "L.pdf",
      size: 5,
    });
    expect(!out.ok && out.error.kind).toBe("signin");
  });

  it("records an upload only when the stored file starts like a PDF", async () => {
    const pdf = async () => ({
      ok: true,
      arrayBuffer: async () =>
        new TextEncoder().encode("%PDF-1.7").buffer as ArrayBuffer,
    });
    const notPdf = async () => ({
      ok: true,
      arrayBuffer: async () =>
        new TextEncoder().encode("PK\u0003\u0004").buffer as ArrayBuffer,
    });
    const { c, calls } = client({
      rpc: () => ({ data: { id: UUID, version: 1 }, error: null }),
    });
    const path = `bellevue/${UUID}.pdf`;
    const ok = await applyLeaseDocFinish(
      c,
      { store: "bellevue", path, name: " Lease.pdf " },
      pdf,
    );
    expect(ok).toEqual({ ok: true, data: { id: UUID } });
    expect(calls[0]).toEqual({
      fn: "bcs_lease_register_document",
      args: { p_store: "bellevue", p_path: path, p_name: "Lease.pdf" },
    });
    const bad = await applyLeaseDocFinish(
      c,
      { store: "bellevue", path, name: "Lease.pdf" },
      notPdf,
    );
    expect(!bad.ok && bad.error.message).toMatch(/real PDF/);
    expect(
      (
        await applyLeaseDocFinish(
          c,
          { store: "dodge", path, name: "Lease.pdf" },
          pdf,
        )
      ).ok,
    ).toBe(false);
  });

  it("lists, removes and signs a preview link through the database", async () => {
    const { c, calls } = client({
      rpc: (fn) =>
        fn === "bcs_lease_documents"
          ? {
              data: {
                canUpload: true,
                documents: [
                  {
                    id: UUID,
                    store: "dodge",
                    name: "L.pdf",
                    size: 5,
                    version: 1,
                    uploaded_at: "2026-11-24",
                  },
                ],
              },
              error: null,
            }
          : fn === "bcs_lease_document_path"
            ? {
                data: { path: `dodge/${UUID}.pdf`, name: "L.pdf" },
                error: null,
              }
            : { data: { id: UUID, version: 2 }, error: null },
    });
    const list = await applyLeaseDocList(c);
    expect(list.ok && list.data.canUpload).toBe(true);
    expect(
      (await applyLeaseDocRemove(c, { id: UUID, expectedVersion: 1 })).ok,
    ).toBe(true);
    const url = await applyLeaseDocUrl(c, { id: UUID });
    expect(url.ok && url.data.url).toBe(
      `https://s.test/bcs-lease-documents/dodge/${UUID}.pdf?r`,
    );
    expect(calls.map((x) => x.fn)).toEqual([
      "bcs_lease_documents",
      "bcs_lease_remove_document",
      "bcs_lease_document_path",
    ]);
  });

  it("maps a refusal from the database to a clear message", async () => {
    const { c } = client({
      rpc: () => ({
        data: null,
        error: {
          code: "42501",
          message: "Only hub admins can remove lease documents",
        },
      }),
    });
    const r = await applyLeaseDocRemove(c, { id: UUID, expectedVersion: 1 });
    expect(!r.ok && r.error.message).toBe(
      "Only hub admins can add or remove lease documents.",
    );
  });
});

import { LEASE_BOOK } from "../data/lease-book";
import { applyLeaseAnalyze, applyLeaseApprove } from "./documents.server";

describe("keeping the lease book in sync", () => {
  const ID = "1f8fad5b-d9cb-469f-a165-70867728950e";
  const stored: Record<string, unknown>[] = [];
  const syncClient = (canUpload = true) => {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const { c } = client({
      rpc: (fn, args) => {
        calls.push({ fn, args });
        if (fn === "bcs_lease_documents")
          return { data: { canUpload, documents: [] }, error: null };
        if (fn === "bcs_lease_document_path")
          return {
            data: { path: `kearney/${ID}.pdf`, name: "Second Amendment.pdf" },
            error: null,
          };
        if (fn === "bcs_lease_book_load") return { data: null, error: null };
        if (fn === "bcs_lease_book_propose")
          return { data: { id: UUID }, error: null };
        if (fn === "bcs_lease_book_proposals")
          return { data: stored, error: null };
        if (fn === "bcs_lease_book_save")
          return { data: { version: 1 }, error: null };
        return { data: null, error: null };
      },
    });
    return { c, calls };
  };
  const extract = async () => ({
    documentKind: "Second Amendment",
    summary: "Extends the term.",
    changes: [
      { field: "exp", value: "2031-12-31", page: "p.1", reason: "Extended" },
    ],
  });

  it("reads the document with AI and records a pending update (admins only)", async () => {
    const { c, calls } = syncClient();
    const r = await applyLeaseAnalyze(
      c,
      { id: ID },
      {
        today: "2026-11-24",
        extract,
        fetchBytes: async () => new Uint8Array([37, 80, 68, 70]),
      },
    );
    expect(
      r.ok && r.data.changes.map((x) => [x.field, x.current, x.proposed]),
    ).toEqual([["exp", "2028-12-31", "2031-12-31"]]);
    expect(
      calls.find((x) => x.fn === "bcs_lease_book_propose")?.args,
    ).toMatchObject({
      p_store: "kearney",
      p_document: ID,
      p_summary: "Second Amendment: Extends the term.",
    });
    const denied = await applyLeaseAnalyze(
      syncClient(false).c,
      { id: ID },
      {
        today: "2026-11-24",
        extract,
        fetchBytes: async () => new Uint8Array(),
      },
    );
    expect(!denied.ok && denied.error.kind).toBe("forbidden");
  });

  it("records nothing when the document changes nothing", async () => {
    const { c, calls } = syncClient();
    const r = await applyLeaseAnalyze(
      c,
      { id: ID },
      {
        today: "2026-11-24",
        extract: async () => ({
          documentKind: "Estoppel",
          summary: "Confirms the lease.",
          changes: [],
        }),
        fetchBytes: async () => new Uint8Array(),
      },
    );
    expect(r.ok && r.data.id).toBe("");
    expect(calls.some((x) => x.fn === "bcs_lease_book_propose")).toBe(false);
  });

  it("approves only the chosen changes and saves a new version from the built-in book", async () => {
    stored.splice(0, stored.length, {
      id: UUID,
      store: "kearney",
      documentId: ID,
      document: "Second Amendment.pdf",
      summary: "",
      changes: [
        {
          field: "exp",
          label: "Current term ends",
          current: "2028-12-31",
          proposed: "2031-12-31",
          page: "p.1",
          reason: "",
        },
        {
          field: "mo",
          label: "Monthly base rent",
          current: 4200,
          proposed: 4400,
          page: "p.1",
          reason: "",
        },
      ],
    });
    const { c, calls } = syncClient();
    const r = await applyLeaseApprove(
      c,
      { id: UUID, fields: ["exp"] },
      "2026-11-24",
    );
    expect(r).toEqual({ ok: true, data: { version: 1 } });
    const save = calls.find((x) => x.fn === "bcs_lease_book_save")!.args as {
      p_expected_version: number;
      p_doc: typeof LEASE_BOOK;
      p_proposal: string;
    };
    expect(save.p_expected_version).toBe(0);
    expect(save.p_proposal).toBe(UUID);
    expect(save.p_doc.stores.kearney.exp).toBe("2031-12-31");
    expect(save.p_doc.stores.kearney.mo).toBe(4200);
  });
});
