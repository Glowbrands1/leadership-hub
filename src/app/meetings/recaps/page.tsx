import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { PrintButton } from "../_components/PrintButton";
import { StatusBadge } from "@/components/StatusBadge";
import { AUTO_SAVED_LABEL } from "@/lib/meetings/autosave";
import { formatDuration, formatHeld } from "@/lib/meetings/doc";
import { solvedOwner, solvedTitle } from "@/lib/meetings/types";
import { todosCompletedPct } from "@/lib/meetings/past";
import { listMeetingPeople, listMyMeetings, listRecaps, loadMeeting, viewerIsHubAdmin } from "@/lib/meetings/data.server";
import { pastMeetings } from "@/lib/meetings/past";
import { formatCentral } from "@/lib/meetings/when";
import { DeleteRecapButton } from "./DeleteRecapButton";
import { MentionText } from "@/components/Mentions";
import { businessDate, todoState } from "@/lib/meetings/dueStatus";

export const metadata: Metadata = { title: "Meeting recaps" };

export default function RecapsPage({ searchParams }: { searchParams: Promise<{ meeting?: string | string[] }> }) {
  return (
    <>
      <PageHeader eyebrow="L10 MEETINGS" title="Meeting recaps">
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

/** Joins class names (ui.tsx's cx is a client function, which a server component cannot call). */
const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");
const chip = (on: boolean) => cx("inline-flex min-h-11 items-center rounded-full px-3.5 text-[13px] font-semibold ring-1 hover:ring-bronze-deep", on ? "bg-ink text-gold-head ring-ink" : "bg-white/70 text-ink ring-line/70");

/**
 * Every concluded meeting the person may open: open to-dos, solved issues, cascading message, rating.
 * Export PDF is per meeting: it shows once one meeting is picked (?meeting=<key>) and prints only that meeting's recaps.
 */
async function RecapList({ searchParams }: { searchParams: Promise<{ meeting?: string | string[]; deleted?: string | string[] }> }) {
  await connection();
  const sp = await searchParams;
  const asked = sp.meeting;
  const [mine, all, isAdmin] = await Promise.all([listMyMeetings(), listRecaps(null), viewerIsHubAdmin()]);
  const deletedNote =
    sp.deleted === "1" ? (
      <p role="status" data-testid="recap-deleted" className="m-0 rounded-lg bg-sunny px-4 py-2 text-sm print:hidden">
        Recap deleted. An admin can restore it.
      </p>
    ) : null;
  if (!mine.ok || !all.ok) {
    const missing = (!mine.ok && mine.reason === "not-configured") || (!all.ok && all.reason === "not-configured");
    return (
      <Card>
        <p className="m-0 text-sm">{missing ? "Sign in to see recaps. Recaps load from the Leadership Hub database, which is not connected in this environment." : "The recaps could not be loaded just now. Please try again in a minute."}</p>
      </Card>
    );
  }
  const names = new Map(mine.meetings.map((m) => [m.key, m.name]));
  // Only a meeting this person may open can be picked; anything else shows every meeting.
  const selected = typeof asked === "string" && names.has(asked) ? asked : null;
  const recaps = all.recaps.filter((r) => !selected || r.meeting_key === selected);
  const picker = (
    <div className="flex flex-col gap-3 print:hidden">
      <nav aria-label="Recaps by meeting" className="flex flex-wrap gap-2">
        <Link href="/meetings/recaps" aria-current={selected ? undefined : "page"} className={chip(!selected)}>
          All meetings
        </Link>
        {mine.meetings.map((m) => (
          <Link key={m.key} href={`/meetings/recaps?meeting=${m.key}`} aria-current={selected === m.key ? "page" : undefined} className={chip(selected === m.key)}>
            {m.name}
          </Link>
        ))}
      </nav>
      {selected ? (
        <div className="flex flex-wrap items-center gap-2">
          <PrintButton label={`Export PDF: ${names.get(selected)} recaps`} />
          <Link href={`/meetings/${selected}/report`} className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-bronze-deep hover:underline">
            {`${names.get(selected)} report`}
          </Link>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted">Pick a meeting to export its recaps as a PDF.</p>
      )}
    </div>
  );
  // The roster of each meeting turns @-mentions into name chips (an id that is not on it stays plain text).
  const people = new Map(await Promise.all(mine.meetings.map(async (m) => [m.key, await listMeetingPeople(m.key)] as const)));
  const today = businessDate();
  // Meetings held before a meeting moved here (imported from Bloom Growth into its document), newest first.
  const earlier = (
    await Promise.all(
      (selected ? [selected] : mine.meetings.map((m) => m.key)).map(async (key) => {
        const loaded = await loadMeeting(key);
        return loaded.ok ? pastMeetings([], loaded.loaded.doc ?? {}).map((m) => ({ ...m, meetingKey: key })) : [];
      }),
    )
  )
    .flat()
    .sort((a, b) => Date.parse(b.heldAt) - Date.parse(a.heldAt));
  const earlierList =
    earlier.length > 0 ? (
      <section aria-label="Earlier meetings from Bloom Growth" className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">Earlier meetings, from Bloom Growth</h2>
        <p className="m-0 text-sm text-muted">Held in Bloom Growth before the meeting moved here. Times are Central (CT).</p>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {earlier.map((m) => {
            const rated = m.attendees.filter((a) => a.rating !== null);
            return (
              <li key={`${m.meetingKey}-${m.key}`}>
                <Card aria-label={`${names.get(m.meetingKey) ?? m.meetingKey} meeting ${formatCentral(m.heldAt)}`} className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="m-0 text-base font-bold">{names.get(m.meetingKey) ?? m.meetingKey}</h3>
                    <span className="text-sm text-muted">
                      {formatCentral(m.heldAt)} · {m.durationSeconds ? formatDuration(m.durationSeconds) : "—"}
                    </span>
                  </div>
                  <p className="m-0 text-sm">
                    Rating {m.ratingAvg !== null ? m.ratingAvg.toFixed(1) : "—"} · {m.issuesSolved} issues solved · {rated.length} of {m.attendees.length} rated
                  </p>
                  {m.attendees.length > 0 && <p className="m-0 text-xs text-muted">{m.attendees.map((a) => `${a.name} (${a.rating ?? "—"})`).join(" · ")}</p>}
                </Card>
              </li>
            );
          })}
        </ul>
      </section>
    ) : null;
  if (recaps.length === 0) {
    return (
      <>
        {picker}
        {deletedNote}
        <Card>
          <p className="m-0 text-sm">{selected ? `No ${names.get(selected)} recaps yet.` : "No recaps yet."} A recap is saved when a meeting ends.</p>
        </Card>
        {earlierList}
      </>
    );
  }
  return (
    <>
      {picker}
      {deletedNote}
      {selected && <p className="m-0 hidden text-lg font-bold print:block">{`${names.get(selected)} recaps`}</p>}
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
      {recaps.map((r) => (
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
              {/* Recaps saved from 15 Nov 2026 record how many of the meeting's to-dos were done; older ones show nothing here. */}
              {todosCompletedPct(r) !== null && (
                <div>
                  <dt className="text-[11px] font-bold tracking-wide text-muted uppercase">To-dos completed</dt>
                  <dd className="m-0 text-3xl font-bold" data-testid="recap-todos-completed">
                    {todosCompletedPct(r)}%
                  </dd>
                </div>
              )}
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
                      <MentionText text={solvedTitle(t)} people={people.get(r.meeting_key)} />
                      {solvedOwner(t) && <span className="text-muted"> · {solvedOwner(t)}</span>}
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
            {r.notes && (
              <div>
                <h3 className="m-0 mb-1 text-sm font-bold">Notes</h3>
                <p className="m-0 text-sm whitespace-pre-wrap" data-testid="recap-notes">
                  <MentionText text={r.notes} people={people.get(r.meeting_key)} />
                </p>
              </div>
            )}
          </Card>
        </li>
      ))}
      </ul>
      {earlierList}
    </>
  );
}
