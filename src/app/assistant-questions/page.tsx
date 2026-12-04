import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { QUESTIONS_PAGE_SIZE, listQuestions, type LoggedQuestion } from "@/lib/assistant/question-log.server";

export const metadata: Metadata = { title: "Assistant questions" };

export default function AssistantQuestionsPage({ searchParams }: { searchParams: Promise<{ before?: string | string[] }> }) {
  return (
    <>
      <PageHeader eyebrow="LEADERSHIP ASSISTANT" title="Questions asked" />
      <p className="m-0 max-w-[70ch] text-sm text-pretty text-muted">
        Questions asked in the Leadership Assistant, newest first, with the answer it gave. You see your own questions. Admins and leadership also see the
        team&apos;s. Attached files are not kept, only their names.
      </p>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading questions…</p>}>
        <QuestionList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function when(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : `${d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} CT`;
}

const OUTCOME: Record<LoggedQuestion["outcome"], string> = { answered: "Answered", error: "Failed", stopped: "Stopped" };
const chip = "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold";

function Entry({ q }: { q: LoggedQuestion }) {
  return (
    <li>
      <Card className="flex flex-col gap-2" data-testid="logged-question">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          <strong className="text-ink">{q.asked_by}</strong>
          <span className="text-muted">{when(q.asked_at)}</span>
          {q.deep && <span className={`${chip} bg-ink text-gold-head`}>Deep think</span>}
          {q.regenerated && <span className={`${chip} bg-white/70 ring-1 ring-line/70`}>Regenerated</span>}
          <span className={`${chip} ${q.outcome === "answered" ? "bg-white/70 ring-1 ring-line/70" : "bg-warn/70 text-warn-ink"}`}>
            {OUTCOME[q.outcome]}
            {q.seconds != null ? ` · ${Math.round(q.seconds)}s` : ""}
          </span>
          {q.page && <span className="text-muted">on {q.page}</span>}
        </div>
        <p className="m-0 text-[15px] font-semibold break-words whitespace-pre-wrap">{q.question}</p>
        {q.attachments.length > 0 && <p className="m-0 text-xs text-muted">Attached: {q.attachments.join(", ")}</p>}
        {q.error && <p className="m-0 text-sm text-warn-ink">{q.error}</p>}
        {q.answer && (
          <details className="group">
            <summary className="cursor-pointer text-[13px] font-semibold text-bronze-deep hover:underline">Show answer</summary>
            <div className="mt-2 rounded-xl bg-white/50 px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap">{q.answer}</div>
          </details>
        )}
      </Card>
    </li>
  );
}

async function QuestionList({ searchParams }: { searchParams: Promise<{ before?: string | string[] }> }) {
  await connection();
  const raw = (await searchParams).before;
  const before = typeof raw === "string" && /^\d{1,18}$/.test(raw) ? Number(raw) : null;
  const res = await listQuestions(before);
  if (!res.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">
          {res.reason === "not-configured"
            ? "The question log lives in the Leadership Hub database, which is not connected in this environment."
            : "The questions could not be loaded just now. Please try again in a minute."}
        </p>
      </Card>
    );
  }
  if (res.rows.length === 0) {
    return (
      <Card>
        <p className="m-0 text-sm">{before ? "No older questions." : "No questions saved yet. Questions are saved from the moment this log was switched on."}</p>
      </Card>
    );
  }
  const last = res.rows.at(-1)!;
  return (
    <>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {res.rows.map((q) => (
          <Entry key={q.id} q={q} />
        ))}
      </ol>
      <nav className="flex gap-4 text-sm font-semibold">
        {before && (
          <Link href="/assistant-questions" className="text-bronze-deep hover:underline">
            ← Newest
          </Link>
        )}
        {res.rows.length === QUESTIONS_PAGE_SIZE && (
          <Link href={`/assistant-questions?before=${last.id}`} className="text-bronze-deep hover:underline">
            Older questions →
          </Link>
        )}
      </nav>
    </>
  );
}
