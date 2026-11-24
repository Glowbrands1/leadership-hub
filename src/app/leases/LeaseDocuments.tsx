"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Card, CardTitle, Modal, cx } from "@/components/ui";
import {
  LEASE_DOCUMENTS,
  leaseDocumentUrl as repoDocumentUrl,
  type LeaseBookData,
} from "@/lib/data/lease-book";
import {
  displayName,
  validateLeaseUpload,
  type LeaseDocumentsData,
  type UploadedLeaseDocument,
} from "@/lib/leases/documents";
import { looksLike } from "@/lib/salon/files";
import type { EditError } from "@/lib/salon/edit";
import {
  finishLeaseUpload,
  leaseDocumentUrl,
  listLeaseDocuments,
  prepareLeaseUpload,
  removeLeaseDocument,
} from "./actions";

type Result<T> = { ok: true; data: T } | { ok: false; error: EditError };

const sizeLabel = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / (1024 * 1024)).toFixed(1)} MB`;

/** Sends a picked PDF straight to Storage with a one-time address, then records it (the app never receives the bytes). */
async function uploadPdf(
  store: string,
  file: File,
  name: string,
): Promise<Result<{ id: string }>> {
  const bad = validateLeaseUpload(name, file.size);
  if (bad) return { ok: false, error: bad };
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!looksLike("pdf", head))
    return {
      ok: false,
      error: {
        kind: "validation",
        message: "The file does not look like a real PDF",
      },
    };
  const prep = await prepareLeaseUpload({ store, name, size: file.size });
  if (!prep.ok) return prep;
  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", new Blob([file], { type: "application/pdf" }));
  const res = await fetch(prep.data.signedUrl, {
    method: "PUT",
    body,
    headers: { "x-upsert": "false" },
  });
  if (!res.ok) {
    return {
      ok: false,
      error:
        res.status === 413
          ? {
              kind: "validation",
              message: "The file is too large (at most 25 MB)",
            }
          : res.status === 401 || res.status === 403
            ? {
                kind: "forbidden",
                message: "Only hub admins can add lease documents.",
              }
            : {
                kind: "unavailable",
                message:
                  "The file could not be uploaded. Nothing was saved; try again in a moment.",
              },
    };
  }
  return finishLeaseUpload({ store, path: prep.data.path, name });
}

/**
 * Lease documents tab: each store's signed leases, amendments and letters. Files listed in the lease book show as slots;
 * hub admins upload a PDF into a slot (it takes the slot's name) or add any other PDF for a store, and can remove one.
 * Everyone who can read them previews them in a window on the page.
 */
export function LeaseDocuments({ book }: { book: LeaseBookData }) {
  const [data, setData] = useState<LeaseDocumentsData | null>(null);
  const [loadError, setLoadError] = useState<EditError | null>(null);
  const [errors, setErrors] = useState<Record<string, EditError | null>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; url: string } | null>(
    null,
  );
  const [tick, setTick] = useState(0);
  const [, start] = useTransition();
  const picker = useRef<HTMLInputElement>(null);
  const target = useRef<{ store: string; slot: string | null } | null>(null);

  useEffect(() => {
    let live = true;
    listLeaseDocuments()
      .then((r) => {
        if (!live) return;
        if (r.ok) {
          setData(r.data);
          setLoadError(null);
        } else setLoadError(r.error);
      })
      .catch(
        () =>
          live &&
          setLoadError({
            kind: "unavailable",
            message:
              "The uploaded documents could not be loaded. Try again in a moment.",
          }),
      );
    return () => {
      live = false;
    };
  }, [tick]);

  const canUpload = data?.canUpload === true;
  const uploads = data?.documents ?? [];
  const uploadedFor = (store: string) =>
    uploads.filter((d) => d.store === store);
  const inSlot = (store: string, title: string) =>
    uploadedFor(store).find((d) => displayName(d.name) === title);

  const total = book.order.reduce(
    (n, k) => n + (LEASE_DOCUMENTS[k]?.length ?? 0),
    0,
  );
  const filled = book.order.reduce(
    (n, k) =>
      n +
      (LEASE_DOCUMENTS[k] ?? []).filter((d) => d.file || inSlot(k, d.title))
        .length,
    0,
  );
  const extras = book.order.reduce(
    (n, k) =>
      n +
      uploadedFor(k).filter(
        (u) =>
          !(LEASE_DOCUMENTS[k] ?? []).some(
            (d) => d.title === displayName(u.name),
          ),
      ).length,
    0,
  );

  const pick = (store: string, slot: string | null) => {
    target.current = { store, slot };
    if (picker.current) {
      picker.current.value = "";
      picker.current.click();
    }
  };

  const onPicked = (file: File | undefined) => {
    const t = target.current;
    if (!file || !t) return;
    const name = t.slot ? `${t.slot}.pdf` : file.name;
    const key = t.slot ? `${t.store}:${t.slot}` : `${t.store}:+`;
    setBusy(key);
    setErrors((e) => ({ ...e, [t.store]: null }));
    start(async () => {
      try {
        const r = await uploadPdf(t.store, file, name);
        if (!r.ok) setErrors((e) => ({ ...e, [t.store]: r.error }));
        else setTick((n) => n + 1);
      } catch {
        setErrors((e) => ({
          ...e,
          [t.store]: {
            kind: "unavailable",
            message:
              "The file could not be uploaded. Nothing was saved; try again in a moment.",
          },
        }));
      } finally {
        setBusy(null);
      }
    });
  };

  const openUploaded = (doc: UploadedLeaseDocument, title: string) => {
    setBusy(`open:${doc.id}`);
    start(async () => {
      try {
        const r = await leaseDocumentUrl({ id: doc.id });
        if (r.ok) setPreview({ title, url: r.data.url });
        else setErrors((e) => ({ ...e, [doc.store]: r.error }));
      } catch {
        setErrors((e) => ({
          ...e,
          [doc.store]: {
            kind: "unavailable",
            message: "The document could not be opened. Try again in a moment.",
          },
        }));
      } finally {
        setBusy(null);
      }
    });
  };

  const remove = (doc: UploadedLeaseDocument) => {
    setConfirming(null);
    setBusy(`rm:${doc.id}`);
    start(async () => {
      try {
        const r = await removeLeaseDocument({
          id: doc.id,
          expectedVersion: doc.version,
        });
        if (!r.ok) setErrors((e) => ({ ...e, [doc.store]: r.error }));
        setTick((n) => n + 1);
      } catch {
        setErrors((e) => ({
          ...e,
          [doc.store]: {
            kind: "unavailable",
            message:
              "The document could not be removed. Try again in a moment.",
          },
        }));
      } finally {
        setBusy(null);
      }
    });
  };

  const smallBtn =
    "inline-flex min-h-9 items-center rounded-full px-3 text-xs font-semibold whitespace-nowrap ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze disabled:opacity-50";

  const actions = (doc: UploadedLeaseDocument, title: string) =>
    canUpload ? (
      confirming === doc.id ? (
        <span className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            className={cx(
              smallBtn,
              "bg-[#fbe1dd] text-[#8f2a1d] ring-[#c2412d]/40",
            )}
            onClick={() => remove(doc)}
          >
            Remove
          </button>
          <button
            type="button"
            className={cx(smallBtn, "ring-line")}
            onClick={() => setConfirming(null)}
          >
            Keep
          </button>
        </span>
      ) : (
        <button
          type="button"
          aria-label={`Remove ${title}`}
          className={cx(
            smallBtn,
            "shrink-0 text-muted ring-line hover:text-ink",
          )}
          disabled={busy !== null}
          onClick={() => setConfirming(doc.id)}
        >
          Remove
        </button>
      )
    ) : null;

  return (
    <section aria-label="Lease documents" className="flex flex-col gap-4">
      <input
        ref={picker}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(e) => onPicked(e.target.files?.[0])}
      />
      <Card className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-[70ch] min-w-0">
          <CardTitle>Lease documents</CardTitle>
          <p className="m-0 mt-1 text-sm leading-relaxed text-muted">
            The signed leases, amendments and supporting letters for each store.
            Select a file to preview it here.
            {canUpload &&
              " As a hub admin you can upload a PDF into any slot, or add another PDF for a store (PDF only, up to 25 MB)."}
          </p>
          {loadError && loadError.kind !== "unavailable" && (
            <p className="m-0 mt-2 text-sm text-[#8f2a1d]">
              {loadError.message}
            </p>
          )}
        </div>
        <span className="rounded-full bg-sunny px-3 py-1 text-sm font-semibold text-bronze-deep ring-1 ring-gold/40">
          {filled} of {total} uploaded{extras ? ` · ${extras} more` : ""}
        </span>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {book.order.map((k) => {
          const s = book.stores[k];
          const slots = LEASE_DOCUMENTS[k] ?? [];
          const others = uploadedFor(k).filter(
            (u) => !slots.some((d) => d.title === displayName(u.name)),
          );
          const count = slots.length + others.length;
          return (
            <Card key={k} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm text-muted">
                    {s.city} · {count} {count === 1 ? "file" : "files"}
                  </div>
                  <h3 className="m-0 text-lg font-semibold">{s.name}</h3>
                </div>
                {canUpload && (
                  <button
                    type="button"
                    className={cx(smallBtn, "bg-ink text-gold-head ring-ink")}
                    disabled={busy !== null}
                    onClick={() => pick(k, null)}
                  >
                    {busy === `${k}:+` ? "Uploading…" : "Upload PDF"}
                  </button>
                )}
              </div>
              {errors[k] && (
                <p
                  role="alert"
                  className="m-0 rounded-lg bg-[#fbe1dd] px-3 py-2 text-sm text-[#8f2a1d]"
                >
                  {errors[k]!.message}
                </p>
              )}
              <ul className="m-0 flex list-none flex-col p-0">
                {slots.map((d) => {
                  const repoUrl = repoDocumentUrl(k, d);
                  const up = inSlot(k, d.title);
                  const ready = Boolean(repoUrl || up);
                  const slotBusy = busy === `${k}:${d.title}`;
                  return (
                    <li
                      key={d.title}
                      className="flex items-start gap-3 border-t border-line/50 py-2.5"
                    >
                      <span
                        aria-hidden
                        className={cx(
                          "mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold",
                          ready
                            ? "bg-[#fbe1dd] text-[#8f2a1d]"
                            : "bg-line/50 text-muted",
                        )}
                      >
                        PDF
                      </span>
                      <div className="min-w-0 flex-1 text-sm leading-relaxed">
                        {ready ? (
                          <button
                            type="button"
                            onClick={() =>
                              up && !repoUrl
                                ? openUploaded(up, d.title)
                                : setPreview({ title: d.title, url: repoUrl! })
                            }
                            className="text-left font-semibold text-bronze-deep hover:underline focus-visible:outline-2 focus-visible:outline-bronze"
                          >
                            {d.title}
                          </button>
                        ) : (
                          <span className="font-medium">{d.title}</span>
                        )}
                        {d.note && <div className="text-muted">{d.note}</div>}
                        {up && (
                          <div className="text-xs text-muted">
                            {sizeLabel(up.size)}
                          </div>
                        )}
                      </div>
                      {ready ? (
                        up && !repoUrl ? (
                          actions(up, d.title)
                        ) : (
                          <span className="shrink-0 pt-0.5 text-xs font-semibold whitespace-nowrap text-[#1b5e37]">
                            Preview
                          </span>
                        )
                      ) : canUpload ? (
                        <button
                          type="button"
                          className={cx(
                            smallBtn,
                            "shrink-0 text-bronze-deep ring-gold/50 hover:bg-sunny",
                          )}
                          disabled={busy !== null}
                          onClick={() => pick(k, d.title)}
                        >
                          {slotBusy ? "Uploading…" : "Upload"}
                        </button>
                      ) : (
                        <span className="shrink-0 pt-0.5 text-xs whitespace-nowrap text-muted">
                          Not uploaded yet
                        </span>
                      )}
                    </li>
                  );
                })}
                {others.map((u) => (
                  <li
                    key={u.id}
                    className="flex items-start gap-3 border-t border-line/50 py-2.5"
                  >
                    <span
                      aria-hidden
                      className="mt-0.5 shrink-0 rounded-md bg-[#fbe1dd] px-1.5 py-0.5 text-[11px] font-bold text-[#8f2a1d]"
                    >
                      PDF
                    </span>
                    <div className="min-w-0 flex-1 text-sm leading-relaxed">
                      <button
                        type="button"
                        onClick={() => openUploaded(u, displayName(u.name))}
                        className="text-left font-semibold text-bronze-deep hover:underline focus-visible:outline-2 focus-visible:outline-bronze"
                      >
                        {displayName(u.name)}
                      </button>
                      <div className="text-xs text-muted">
                        {sizeLabel(u.size)}
                      </div>
                    </div>
                    {actions(u, displayName(u.name))}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>

      <Modal
        wide
        open={preview !== null}
        title={preview?.title ?? ""}
        onClose={() => setPreview(null)}
        footer={
          <>
            {preview && (
              <a
                href={preview.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-bronze-deep ring-1 ring-line hover:bg-white/70"
              >
                Open in new tab
              </a>
            )}
            <Button onClick={() => setPreview(null)}>Close</Button>
          </>
        }
      >
        {preview && (
          <iframe
            src={preview.url}
            title={preview.title}
            className="h-[70vh] w-full rounded-xl border border-line bg-white"
          />
        )}
      </Modal>
    </section>
  );
}
