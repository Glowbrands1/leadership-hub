"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import {
  TRAINING_FILES_MAX,
  TRAINING_FILE_ACCEPT,
  TRAINING_FILE_HINT,
  extensionOf,
  formatBytes,
  looksLike,
  validateTrainingUpload,
  type SubmissionFile,
} from "@/lib/ai-training/files";
import { finishTrainingFileAction, openTrainingFileAction, prepareTrainingFileAction, putFixtureTrainingFileAction } from "../actions";

/**
 * "Attach a file (optional)" on a response (a manager, 7 Dec 2026: "I can see the option to submit, but I cannot attach a
 * document."). Each file goes from the browser straight to the private bucket as it is picked; the response then lists
 * {name, path} and the database re-checks every one when it is sent. Removing a file only takes it off the response.
 */
export function AttachFiles({
  files,
  onChange,
  onBusy,
  disabled = false,
}: {
  files: SubmissionFile[];
  onChange: (update: (files: SubmissionFile[]) => SubmissionFile[]) => void;
  onBusy?: (busy: boolean) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const full = files.length >= TRAINING_FILES_MAX;

  const attach = async (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    if (picked.length === 0) return;
    setError(null);
    onBusy?.(true);
    const problems: string[] = [];
    let room = TRAINING_FILES_MAX - files.length;
    for (const file of picked) {
      if (room <= 0) {
        problems.push(`${file.name}: attach ${TRAINING_FILES_MAX} files at most.`);
        continue;
      }
      setBusy(`Uploading ${file.name}…`);
      try {
        const bad = validateTrainingUpload(file.name, file.size);
        if (bad) {
          problems.push(`${file.name}: ${bad}`);
          continue;
        }
        const ext = extensionOf(file.name) === "jpeg" ? "jpg" : (extensionOf(file.name) ?? "");
        if (!looksLike(ext, new Uint8Array(await file.slice(0, 16).arrayBuffer()))) {
          problems.push(`${file.name} does not look like a real ${ext.toUpperCase()} file, so it was not attached.`);
          continue;
        }
        const prep = await prepareTrainingFileAction({ name: file.name, size: file.size });
        if (!prep.ok) {
          problems.push(`${file.name}: ${prep.message}`);
          continue;
        }
        if (prep.data.mode === "fixture") {
          const form = new FormData();
          form.append("path", prep.data.path);
          form.append("file", file);
          const put = await putFixtureTrainingFileAction(form);
          if (!put.ok) {
            problems.push(`${file.name}: ${put.message}`);
            continue;
          }
        } else {
          // From here straight to Storage: the app never receives the bytes.
          const body = new FormData();
          body.append("cacheControl", "3600");
          body.append("", new Blob([file], { type: prep.data.contentType }));
          const res = await fetch(prep.data.signedUrl, { method: "PUT", body, headers: { "x-upsert": "false" } });
          if (!res.ok) {
            problems.push(
              res.status === 413
                ? `${file.name} is larger than 25 MB.`
                : res.status === 401 || res.status === 403
                  ? `${file.name}: you cannot attach files here.`
                  : `${file.name} could not be uploaded. Nothing was attached; try again in a moment.`,
            );
            continue;
          }
        }
        const done = await finishTrainingFileAction({ path: prep.data.path, name: file.name });
        if (!done.ok) {
          problems.push(`${file.name}: ${done.message}`);
          continue;
        }
        onChange((xs) => (xs.some((x) => x.path === done.data.path) ? xs : [...xs, done.data]));
        room -= 1;
      } catch {
        problems.push(`${file.name} could not be uploaded. Nothing was attached; check your connection and try again.`);
      }
    }
    setBusy(null);
    onBusy?.(false);
    if (input.current) input.current.value = "";
    if (problems.length) setError(problems.join(" "));
  };

  return (
    <div className="flex flex-col gap-1.5" data-testid="attach-files">
      <span className="text-sm font-semibold">Attach a file (optional)</span>
      {files.length ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {files.map((f) => (
            <li key={f.path} className="flex items-center justify-between gap-2 rounded-lg bg-cream px-3 py-1.5 text-sm">
              <span className="min-w-0 break-all">
                📎 {f.name} <span className="text-xs text-muted">({formatBytes(f.size)})</span>
              </span>
              <Button variant="outline" onClick={() => onChange((xs) => xs.filter((x) => x.path !== f.path))} disabled={disabled || !!busy} aria-label={`Remove ${f.name}`}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          multiple
          accept={TRAINING_FILE_ACCEPT}
          aria-label="Attach a file"
          className="sr-only"
          data-testid="attach-files-input"
          onChange={(e) => void attach(e.target.files)}
        />
        <Button variant="outline" onClick={() => input.current?.click()} disabled={disabled || !!busy || full}>
          {files.length ? "Attach another file" : "Choose a file"}
        </Button>
        <span className="text-xs text-muted">{busy ?? (full ? `${TRAINING_FILES_MAX} files attached (the most a response can take).` : TRAINING_FILE_HINT)}</span>
      </div>
      {error ? (
        <p className="m-0 text-sm font-semibold text-bronze-deep" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The files on a response, each opened in a new tab through a one-hour link (the author or a reviewer). A response made in
 * Ask Sunny or Ask Bubbles (`source`) has its link signed by that app.
 */
export function FileLinks({ files, source, submissionId }: { files: SubmissionFile[]; source?: "sunny" | "bubbles"; submissionId?: string }) {
  const [note, setNote] = useState<{ text: string; href?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!files.length) return null;
  const open = async (f: SubmissionFile) => {
    setNote(null);
    setBusy(f.path);
    try {
      const r = await openTrainingFileAction(source ? { path: f.path, name: f.name, source, submissionId } : { path: f.path, name: f.name });
      if (!r.ok) {
        setNote({ text: r.message });
        return;
      }
      const href =
        r.data.kind === "url"
          ? r.data.url
          : URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data.base64), (c) => c.charCodeAt(0))], { type: r.data.mime }));
      window.open(href, "_blank", "noopener,noreferrer");
      // A browser that blocks the new tab gives no sign, so say what to do instead of leaving the click looking dead.
      setNote({ text: `${f.name}: if it did not open, your browser may have blocked the new tab.`, href });
    } catch {
      setNote({ text: "The file could not be opened. Check your connection and try again." });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="mt-2 flex flex-col gap-1" data-testid="submission-files">
      <p className="m-0 text-xs font-semibold text-muted">Attached files ({files.length})</p>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {files.map((f) => (
          <li key={f.path}>
            <button
              type="button"
              onClick={() => void open(f)}
              disabled={busy === f.path}
              className="inline-flex items-center gap-1 rounded-full bg-cream px-3 py-1 text-sm break-all text-bronze-deep underline underline-offset-2 disabled:opacity-60"
            >
              📎 {f.name} <span className="text-xs text-muted no-underline">({formatBytes(f.size)})</span>
            </button>
          </li>
        ))}
      </ul>
      {note ? (
        <p className="m-0 text-xs text-muted" role="status">
          {note.text}{" "}
          {note.href ? (
            <a href={note.href} target="_blank" rel="noreferrer" className="underline">
              Open it here
            </a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
