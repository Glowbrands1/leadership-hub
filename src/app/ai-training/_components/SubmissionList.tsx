"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Badge, Button, Card, Field, inputClass, type Tone } from "@/components/ui";
import { SUBMISSION_STATUS_LABEL, type SubmissionStatus, type TrainingSubmission } from "@/lib/ai-training/types";
import type { SubmissionFile } from "@/lib/ai-training/files";
import { editMySubmissionAction } from "../actions";
import { AttachFiles, FileLinks } from "./SubmissionFiles";

export const SUBMISSION_TONE: Record<SubmissionStatus, Tone> = { pending: "ok", approved: "ok", changes_requested: "warn" };

export function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) + " CT";
}

/** The reader's own submissions, with their review. Editable until approved. */
export function SubmissionList({ submissions, showLesson = false }: { submissions: TrainingSubmission[]; showLesson?: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {submissions.map((submission) => (
        <OwnSubmission key={submission.id} submission={submission} showLesson={showLesson} />
      ))}
    </div>
  );
}

export function StatusBadge({ status }: { status: SubmissionStatus }) {
  return (
    <Badge tone={SUBMISSION_TONE[status]} className={status === "approved" ? "bg-sunny text-bronze-deep" : undefined}>
      {SUBMISSION_STATUS_LABEL[status]}
    </Badge>
  );
}

function OwnSubmission({ submission, showLesson }: { submission: TrainingSubmission; showLesson: boolean }) {
  const [editing, setEditing] = useState(false);
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-xs text-muted">{formatWhen(submission.createdAt)}</p>
          <p className="m-0 mt-0.5 font-semibold break-words">{submission.title}</p>
          {showLesson && submission.lessonTitle ? (
            <p className="m-0 mt-0.5 text-sm text-muted">
              Lesson:{" "}
              {submission.lessonHref ? (
                <Link href={submission.lessonHref} className="text-bronze-deep underline underline-offset-2">
                  {submission.lessonTitle}
                </Link>
              ) : (
                submission.lessonTitle
              )}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={submission.status} />
          {submission.status !== "approved" && !editing ? (
            <Button variant="outline" onClick={() => setEditing(true)}>
              Edit
            </Button>
          ) : null}
        </div>
      </div>
      {editing ? <EditForm submission={submission} onDone={() => setEditing(false)} /> : <SubmissionBody submission={submission} />}
    </Card>
  );
}

export function SubmissionBody({ submission }: { submission: TrainingSubmission }) {
  return (
    <>
      {submission.body ? <p className="m-0 mt-3 text-sm break-words whitespace-pre-wrap">{submission.body}</p> : null}
      {submission.linkUrl ? (
        <a href={submission.linkUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm break-all text-bronze-deep underline underline-offset-2">
          {submission.linkUrl}
          <span aria-hidden>↗</span>
        </a>
      ) : null}
      <FileLinks files={submission.files ?? []} source={submission.source} submissionId={submission.id} />
      {submission.feedback ? (
        <div className="mt-3 rounded-xl bg-cream p-3 text-sm">
          <p className="m-0 text-xs font-semibold text-muted">Feedback{submission.reviewedByName ? ` from ${submission.reviewedByName}` : ""}</p>
          <p className="m-0 mt-1 whitespace-pre-wrap">{submission.feedback}</p>
        </div>
      ) : null}
    </>
  );
}

function EditForm({ submission, onDone }: { submission: TrainingSubmission; onDone: () => void }) {
  const [title, setTitle] = useState(submission.title);
  const [body, setBody] = useState(submission.body);
  const [link, setLink] = useState(submission.linkUrl ?? "");
  const [files, setFiles] = useState<SubmissionFile[]>(submission.files ?? []);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-3 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const result = await editMySubmissionAction({ id: submission.id, title, body, linkUrl: link, files: files.map(({ name, path }) => ({ name, path })) });
          if (result.ok) onDone();
          else setError(result.message);
        });
      }}
    >
      <Field label="Title">
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
      </Field>
      <Field label="Your response">
        <textarea className={`${inputClass} py-2`} value={body} onChange={(e) => setBody(e.target.value)} rows={6} maxLength={20000} />
      </Field>
      <Field label="Link (optional)">
        <input className={inputClass} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
      </Field>
      <AttachFiles files={files} onChange={setFiles} onBusy={setUploading} disabled={pending} />
      {error ? (
        <p className="m-0 text-sm font-semibold text-bronze-deep" role="alert">
          {error}
        </p>
      ) : null}
      <p className="m-0 text-xs text-muted">Saving sends it back for review.</p>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={pending || uploading}>
          {pending ? "Saving…" : uploading ? "Uploading…" : "Save"}
        </Button>
        <Button variant="outline" onClick={onDone} disabled={pending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
