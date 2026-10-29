"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { EditError } from "@/lib/salon/edit";
import { FILE_ACCEPT, formatBytes, validateFileUpload, type FileHistoryEntry, type SalonFile } from "@/lib/salon/files";
import { explainFailure } from "./explain-failure";
import { fileHistory, fileUrl, listFiles, removeFile, restoreFile, uploadFile } from "./actions";
import { useSalon } from "./SalonDetailsApp";

const when = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" }) : "";
};

function Problem({ error }: { error: EditError }) {
  return (
    <div className="ed-error" role="alert" data-testid="files-error" data-kind={error.kind} style={{ marginLeft: 0 }}>
      {error.message}
    </div>
  );
}

/**
 * The files uploaded to the Hub for one salon, on the Documents tab. Everyone who can see Salon Details sees the list
 * and can download (a link that works for five minutes); with Edit on, editors upload, remove (kept, never deleted),
 * bring files back and read who did what.
 */
export function UploadedFiles({ code }: { code: string }) {
  const { editMode, names } = useSalon();
  const [files, setFiles] = useState<SalonFile[] | null>(null);
  const [removed, setRemoved] = useState<SalonFile[]>([]);
  const [history, setHistory] = useState<FileHistoryEntry[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState<EditError | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<File | null>(null);

  const who = (id: string | null | undefined) => (id && names[id]) || (id ? "a teammate" : "");

  const [tick, setTick] = useState(0);
  const reload = () => setTick((n) => n + 1);

  useEffect(() => {
    // Loads when the tab opens, when Edit is switched, and after every change.
    let live = true;
    (async () => {
      try {
        const r = await listFiles({ code });
        if (!live) return;
        if (!r.ok) {
          setError(r.error);
          setFiles((f) => f ?? []);
          return;
        }
        setFiles(r.data);
        if (editMode) {
          const [gone, h] = await Promise.all([listFiles({ code, removed: true }), fileHistory({ code })]);
          if (!live) return;
          if (gone.ok) setRemoved(gone.data);
          if (h.ok) setHistory(h.data);
        }
      } catch {
        const e = await explainFailure();
        if (live) {
          setError(e);
          setFiles((f) => f ?? []);
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [code, editMode, tick]);

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: EditError }>, after?: () => void) =>
    start(async () => {
      setError(null);
      try {
        const r = await fn();
        if (!r.ok) {
          setError(r.error);
          if (r.error.kind === "conflict" || r.error.kind === "gone") reload();
          return;
        }
        after?.();
        reload();
      } catch {
        setError(await explainFailure());
      }
    });

  const upload = () => {
    if (!picked) return;
    const bad = validateFileUpload(picked.name, picked.size);
    if (bad) {
      setError(bad);
      return;
    }
    const form = new FormData();
    form.set("code", code);
    form.set("file", picked);
    run(
      () => uploadFile(form),
      () => {
        setPicked(null);
        if (input.current) input.current.value = "";
      },
    );
  };

  const open = (id: string) =>
    start(async () => {
      setError(null);
      try {
        const r = await fileUrl({ id });
        if (!r.ok) {
          setError(r.error);
          if (r.error.kind === "gone") reload();
          return;
        }
        window.open(r.data.url, "_blank", "noopener");
      } catch {
        setError(await explainFailure());
      }
    });

  return (
    <div className="card" data-hub-addition="" data-testid="files-card" style={{ maxWidth: 900, marginTop: 18 }}>
      <h3>Files uploaded to the Hub{files ? ` · ${files.length}` : ""}</h3>
      {files === null ? <div className="ed-hint">Loading…</div> : null}
      {files && !files.length ? <p style={{ color: "var(--ink-3)" }}>No files have been uploaded for this salon yet.</p> : null}
      {files?.length ? (
        <ul className="doclist" data-testid="files-list">
          {files.map((f) => (
            <li key={f.id} data-testid={`file-${f.id}`} className="filerow">
              <span className="ft">{f.name.split(".").pop()?.toUpperCase().slice(0, 4)}</span>
              <span className="filename">
                {f.name}
                <span className="ed-hint">
                  {" "}
                  · {formatBytes(f.size)} · {when(f.uploaded_at)}
                  {editMode && f.uploaded_by ? ` · ${who(f.uploaded_by)}` : ""}
                </span>
              </span>
              <span className="fileactions">
                <button type="button" className="ed-cancel" data-testid={`file-${f.id}-download`} disabled={pending} onClick={() => open(f.id)}>
                  Open
                </button>
                {editMode ? (
                  confirming === f.id ? (
                    <>
                      <button
                        type="button"
                        className="ed-save"
                        data-testid={`file-${f.id}-remove-confirm`}
                        disabled={pending}
                        onClick={() => run(() => removeFile({ id: f.id, expectedVersion: f.version }), () => setConfirming(null))}
                      >
                        Yes, remove
                      </button>
                      <button type="button" className="ed-cancel" data-testid={`file-${f.id}-remove-cancel`} onClick={() => setConfirming(null)}>
                        Keep
                      </button>
                    </>
                  ) : (
                    <button type="button" className="ed-cancel" data-testid={`file-${f.id}-remove`} disabled={pending} onClick={() => setConfirming(f.id)}>
                      Remove
                    </button>
                  )
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {editMode ? (
        <div className="fileupload" data-testid="file-upload" style={{ marginTop: 12 }}>
          <label className="ed-hint" htmlFor={`file-input-${code}`}>
            Add a file (PDF, Word, Excel, PNG or JPG, up to 25 MB)
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 4 }}>
            <input
              id={`file-input-${code}`}
              ref={input}
              type="file"
              accept={FILE_ACCEPT}
              data-testid="file-input"
              onChange={(e) => {
                setError(null);
                setPicked(e.target.files?.[0] ?? null);
              }}
            />
            <button type="button" className="ed-save" data-testid="file-upload-save" disabled={!picked || pending} onClick={upload}>
              {pending ? "Working…" : "Upload"}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <Problem error={error} /> : null}
      {editMode && removed.length ? (
        <details style={{ marginTop: 12 }} data-testid="files-removed">
          <summary>
            <b>Removed files · {removed.length}</b>
          </summary>
          <ul className="doclist">
            {removed.map((f) => (
              <li key={f.id} data-testid={`file-removed-${f.id}`} className="filerow">
                <span className="filename">
                  {f.name}
                  <span className="ed-hint">
                    {" "}
                    · removed {when(f.removed_at)}
                    {f.removed_by ? ` by ${who(f.removed_by)}` : ""}
                  </span>
                </span>
                <span className="fileactions">
                  <button type="button" className="ed-cancel" data-testid={`file-removed-${f.id}-restore`} disabled={pending} onClick={() => run(() => restoreFile({ id: f.id, expectedVersion: f.version }))}>
                    Bring back
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {editMode ? (
        <div style={{ marginTop: 12 }}>
          <button type="button" className="ed-cancel" data-testid="files-history-toggle" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
            File history
          </button>
          {showHistory ? (
            <ul className="doclist" data-testid="files-history">
              {history === null ? <li className="ed-hint">Loading…</li> : null}
              {history?.length === 0 ? <li className="ed-hint">Nothing has been uploaded or removed yet.</li> : null}
              {history?.map((h) => (
                <li key={h.id} data-testid={`files-history-${h.id}`}>
                  <span>
                    {h.name} · <b>{h.action}</b> · {when(h.at)}
                    {h.by ? ` · ${who(h.by)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
