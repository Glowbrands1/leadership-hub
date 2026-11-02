import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { PrintButton } from "../_components/PrintButton";
import { StatusBadge } from "@/components/StatusBadge";
import { AUTO_SAVED_LABEL } from "@/lib/meetings/autosave";
import { formatDuration, formatHeld } from "@/lib/meetings/doc";
import { listMeetingPeople, listMyMeetings, listRecaps, viewerIsHubAdmin } from "@/lib/meetings/data.server";
import { DeleteRecapButton } from "./DeleteRecapButton";
import { MentionText } from "@/components/Mentions";
import { businessDate, todoState } from "@/lib/meetings/dueStatus";

export const metadata: Metadata = { title: "Meeting recaps" };

export default function RecapsPage({ searchParams }: PageProps<"/meetings/recaps">) {
  return (
    <>
      <PageHeader eyebrow="L10 MEETINGS" title="Meeting recaps">
        <PrintButton />
        <Link href="/meetings" className="text-[13px] font-semibold text-bronze-deep hover:underline print:hidden">
          ← All meetings
        </Link>
      </PageHeader>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading recaps…</p>}>
        <RecapList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** Every concluded meeting the person may open: open to-dos, solved issues, cascading message, rating. */
async function RecapList({ searchParams }: { searchParams: PageProps<"/meetings/recaps">["searchParams"] }) {
  await connection();
  const [mine, result, isAdmin, params] = await Promise.all([listMyMeetings(), listRecaps(null), viewerIsHubAdmin(), searchParams]);
  const deletedNote =
    params.deleted === "1" ? (
      <p role="status" data-testid="recap-deleted" className="m-0 rounded-lg bg-sunny px-4 py-2 text-sm print:hidden">
        Recap deleted. An admin can restore it.
      </p>
    ) : null;
  if (!mine.ok || !result.ok) {
    const missing = (!mine.ok && mine.reason === "not-configured") || (!result.ok && result.reason === "not-configured");
    return (
      <Card>
        <p className="m-0 text-sm">{missing ? "Sign in to see recaps. Recaps load from the Leadership Hub database, which is not connected in this environment." : "The recaps could not be loaded just now. Please try again in a minute."}</p>
      </Card>
    );
  }
  const names = new Map(mine.meetings.map((m) => [m.key, m.name]));
  // The roster of each meeting turns @-mentions into name chips (an id that is not on it stays plain text).
  const people = new Map(await Promise.all(mine.meetings.map(async (m) => [m.key, await listMeetingPeople(m.key)] as const)));
  const today = businessDate();
  if (result.recaps.length === 0) {
    return (
      <>
        {deletedNote}
        <Card>
          <p className="m-0 text-sm">No recaps yet. A recap is saved when a meeting ends.</p>
        </Card>
      </>
    );
  }
  return (
    <>
    {deletedNote}
    <ul className="m-0 flex list-none flex-col gap-4 p-0">
      {result.recaps.map((r) => (
        <li key={r.id}>
          <Card aria-label={`${names.get(r.meeting_key) ?? r.meeting_key} recap ${formatHeld(r.held_at)}`} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="m-0 text-lg font-bold">{names.get(r.meeting_key) ?? r.meeting_key}</h2>
              <span className="flex flex-wrap items-center gap-3 text-sm text-muted">
                {formatHeld(r.held_at)} · {formatDuration(r.duration_seconds)}
                {isAdmin && <DeleteRecapButton id={r.id} label={`${names.get(r.meeting_key) ?? r.meeting_key} recap from ${formatHeld(r.held_at)}`} />}
              </span>
            </div>
            {r.auto_saved && (
              <p data-testid="recap-auto-saved" className="m-0 self-start rounded-full bg-warn px-3 py-1 text-xs font-bold text-warn-ink">
                {AUTO_SAVED_LABEL}. Nobody pressed End, so ratings and the cascading message may be incomplete.
              </p>
            )}
            <dl className="m-0 grid grid-cols-3 gap-3 text-sm max-[500px]:grid-cols-1">
              <div>
                <dt className="text-[11px] font-bold tracking-wide text-muted uppercase">Overall rating</dt>
                <dd className="m-0 text-3xl font-bold">{r.rating_avg != null ? Number(r.rating_avg).toFixed(1) : "—"}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-wide text-muted uppercase">Issues solved</dt>
                <dd className="m-0 text-3xl font-bold">{r.resolved_issues?.length ?? 0}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold tracking-wide text-muted uppercase">Attendees</dt>
                <dd className="m-0">
                  {(r.attendees ?? []).map((a) => (
                    <span key={a.name} className="mr-1.5 inline-block text-xs">
                      {a.name}
                      {a.rating != null ? ` · ${a.rating}` : ""}
                    </span>
                  ))}
                </dd>
              </div>
            </dl>
            {(r.open_todos?.length ?? 0) > 0 && (
              <div>
                <h3 className="m-0 mb-1 text-sm font-bold">Outstanding to-dos</h3>
                <ul className="m-0 list-disc pl-5 text-sm">
                  {r.open_todos.map((t, i) => (
                    <li key={i}>
                      <MentionText text={t.text ?? ""} people={people.get(r.meeting_key)} /> <span className="text-muted">· {t.owner} · {t.dueDate ?? t.due}</span>
                      {todoState({ done: false, dueDate: t.dueDate }, today) !== "none" && <StatusBadge className="ml-2 align-middle" state={todoState({ done: false, dueDate: t.dueDate }, today) as "overdue" | "soon"} />}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(r.resolved_issues?.length ?? 0) > 0 && (
              <div>
                <h3 className="m-0 mb-1 text-sm font-bold">Issues solved</h3>
                <ul className="m-0 list-disc pl-5 text-sm">
                  {r.resolved_issues.map((t, i) => (
                    <li key={i}>
                      <MentionText text={t} people={people.get(r.meeting_key)} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {r.cascade && (
              <div>
                <h3 className="m-0 mb-1 text-sm font-bold">Cascading message</h3>
                <p className="m-0 text-sm">
                  <MentionText text={r.cascade} people={people.get(r.meeting_key)} />
                </p>
              </div>
            )}
          </Card>
        </li>
      ))}
    </ul>
    </>
  );
}
