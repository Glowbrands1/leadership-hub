"use client";

import { useState } from "react";
import { Button, cx, inputClass } from "@/components/ui";
import { MentionField, MentionText, useMentionPlain, useMentionRoster } from "@/components/Mentions";
import { SharedFiles } from "./SharedFiles";
import { RANKS, canVote, groupRanks, myRank, newItemId, previousOrder, searchIssues, sortIssues, tallyVotes, toggleSolved, toggleVote, voterIds, type Voter } from "@/lib/meetings/doc";
import type { Attendee, Headline, Issue, MeetingDoc, Rock, Todo } from "@/lib/meetings/types";

const initials = (name?: string) => (name ?? "").split(" ").map((n) => n[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();

const firstName = (name: string) => name.trim().split(/[\s@]+/)[0]?.toLowerCase() ?? "";

/**
 * Who has ranked and who has not.
 *
 * Matching rule: votes are keyed by the voter's sign-in id. An attendee is matched to a person on the meeting's
 * member list (l10_meeting_people, the @-mention roster) by full name, case-insensitive, and counts as voted when
 * that person's id has a vote. Only when the attendee is not on the list, or two people on it share that full name,
 * does it fall back to the first name (the voter's stored sign-in first name), which cannot tell apart two people
 * with the same first name.
 */
export function votingStatus(issues: Issue[], attendees: Pick<Attendee, "name">[], people: readonly { id: string; name: string }[] = []): { voted: string[]; waiting: string[] } {
  const voted = [...new Set(tallyVotes(issues).flatMap((row) => RANKS.flatMap((n) => row.names[n])))].sort((a, b) => a.localeCompare(b));
  const votedFirst = new Set(voted.map(firstName));
  const ids = voterIds(issues);
  const norm = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
  const byName = new Map<string, string | null>();
  for (const p of people) byName.set(norm(p.name), byName.has(norm(p.name)) ? null : p.id);
  const hasVoted = (name: string) => {
    const id = byName.get(norm(name));
    return id ? ids.has(id) : votedFirst.has(firstName(name));
  };
  const waiting = attendees.map((a) => a.name).filter((n) => n && !hasVoted(n));
  return { voted, waiting };
}

/** The room's view of the ranking: for every issue someone ranked, who gave it 1, 2 and 3, and who has not voted yet. */
export function RankOverview({ issues, attendees }: { issues: Issue[]; attendees: Pick<Attendee, "name">[] }) {
  const plain = useMentionPlain();
  const roster = useMentionRoster();
  const tally = tallyVotes(issues);
  const previous = previousOrder(issues);
  const { voted, waiting } = votingStatus(issues, attendees, roster);
  const previousLine = previous.map((i) => `${i.rank} ${plain(i.title)}`).join(" · ");
  return (
    <section aria-label="Ranking overview" className="flex flex-col gap-3 rounded-[10px] border border-line bg-white p-4 shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-base font-bold">Ranking overview</h3>
        <span className="text-xs text-muted">Each person ranks up to three issues. Most #1 votes first, then #2, then #3.</span>
      </div>
      {tally.length === 0 ? (
        <p className="m-0 text-sm text-muted" data-testid="rank-empty">
          Nobody has ranked yet. Press Rank on an issue to give it your 1, then 2, then 3; press it again to clear it.
        </p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Ranked issues">
          {tally.map((row, n) => (
            <li key={row.issue.id} data-testid="rank-row" className="rounded-lg bg-cream px-3 py-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="min-w-0 text-sm font-semibold">
                  {n < 3 && <span className="mr-2 inline-flex size-6 items-center justify-center rounded-full bg-gold text-xs font-extrabold text-ink" aria-label={`Room rank ${n + 1}`}>{n + 1}</span>}
                  <MentionText text={row.issue.title} />
                </span>
                <span className="text-xs font-semibold text-muted">
                  {row.total} {row.total === 1 ? "vote" : "votes"}
                </span>
              </div>
              <dl className="m-0 mt-1.5 grid grid-cols-3 gap-2 text-xs max-[520px]:grid-cols-1">
                {RANKS.map((r) => (
                  <div key={r} className="min-w-0">
                    <dt className="inline font-bold">#{r} · {row.names[r].length}</dt>{" "}
                    <dd className="m-0 inline text-muted">{row.names[r].length ? `(${row.names[r].join(", ")})` : ""}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ol>
      )}
      {previous.length > 0 && (
        <p className="m-0 text-xs text-muted" data-testid="rank-previous">
          {tally.length ? "Previous shared order (before per-person ranking): " : "Until someone ranks, the previous shared order is used: "}
          {previousLine}
        </p>
      )}
      <p className="m-0 text-xs" data-testid="rank-voters">
        <b>Voted:</b> {voted.length ? voted.join(", ") : "nobody yet"}
        {attendees.length > 0 && (
          <>
            {" · "}
            <b>Waiting:</b> {waiting.length ? waiting.join(", ") : "nobody"}
          </>
        )}
      </p>
    </section>
  );
}

/** Identify, Discuss, Solve. Rank (each person their own 1–3), solve, edit, delete, and convert to a to-do, rock or headline. */
export function Ids({
  doc,
  edit,
  session,
  meetingKey,
  voter = { id: "anonymous", name: "Someone" },
  attendees = [],
}: {
  doc: MeetingDoc;
  edit: (fn: (d: MeetingDoc) => MeetingDoc) => void;
  session: string;
  meetingKey?: string;
  /** The signed-in person: their rank presses are recorded under this id and name. */
  voter?: Voter;
  /** The meeting's attendees, for "Voted / Waiting". */
  attendees?: Pick<Attendee, "name">[];
}) {
  const plain = useMentionPlain();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [showSolved, setShowSolved] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** The row whose Delete was pressed and awaits a second, deliberate press. */
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const setIssues = (fn: (xs: Issue[]) => Issue[]) => edit((d) => ({ ...d, issues: fn(d.issues) }));
  const filtered = searchIssues(sortIssues(doc.issues), query);
  const roomRanks = groupRanks(doc.issues);
  const open = filtered.filter((i) => !i.resolved);
  const solved = filtered.filter((i) => i.resolved);
  const active = doc.issues.find((i) => i.id === activeId) ?? null;
  const patch = (id: string, p: Partial<Issue>) => setIssues((xs) => xs.map((i) => (i.id === id ? { ...i, ...p } : i)));

  const add = () => {
    const t = text.trim();
    if (!t) return;
    setIssues((xs) => [...xs, { id: newItemId(), title: t, notes: "", resolved: false }]);
    setText("");
  };

  const remove = (id: string) => {
    setIssues((xs) => xs.filter((i) => i.id !== id));
    if (activeId === id) setActiveId(null);
    setConfirmId(null);
  };

  const row = (i: Issue) => (
    <li key={i.id} className={cx("flex flex-wrap items-center gap-2 rounded-[10px] border p-2.5 shadow-card", i.id === activeId ? "border-bronze bg-sunny" : "border-line bg-white")}>
      {(() => {
        const room = roomRanks.get(i.id);
        return room ? (
          <span title={`Room's rank ${room}`} aria-label={`Room's rank ${room}`} className="flex size-11 flex-none items-center justify-center rounded-full border-2 border-ink bg-gold text-xl font-extrabold text-ink">
            {room}
          </span>
        ) : (
          <span aria-hidden className="size-11 flex-none max-[520px]:hidden" />
        );
      })()}
      {(() => {
        const mine = myRank(i, voter.id);
        const can = canVote(doc.issues, i.id, voter.id);
        const hint = i.resolved
          ? "Solved issues are not ranked"
          : mine
            ? `Your #${mine}. Click again to clear it.`
            : !can
              ? "You have used 1, 2 and 3: clear one of yours first"
              : "Click to give this issue your next free number (1, 2, 3)";
        return (
          <button
            type="button"
            aria-label={`Rank by you: ${mine ?? "none"}: ${plain(i.title)}`}
            aria-pressed={!!mine}
            title={hint}
            aria-disabled={!can || undefined}
            onClick={() => can && setIssues((xs) => toggleVote(xs, i.id, voter))}
            className={cx(
              "flex h-11 min-w-16 flex-none items-center justify-center rounded-full border-2 px-3 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black",
              mine ? "border-bronze bg-sunny text-ink" : "border-line bg-cream text-muted hover:bg-white",
              !can && !mine && "cursor-not-allowed opacity-50",
            )}
          >
            {mine ? `You: ${mine}` : "Rank"}
          </button>
        );
      })()}
      <button type="button" onClick={() => setActiveId(i.id === activeId ? null : i.id)} className={cx("min-w-[140px] flex-1 text-left text-sm", i.resolved && "text-muted line-through")}>
        <span className="font-semibold"><MentionText text={i.title} /></span>
        {(i.files?.length ?? 0) > 0 && <span className="ml-2 text-xs text-muted">📎 {i.files!.length}</span>}
      </button>
      {i.addedBy && (
        <span title={`Added by ${i.addedBy}`} className="flex size-6 flex-none items-center justify-center rounded-full bg-cream text-[10px] font-bold">
          {initials(i.addedBy)}
        </span>
      )}
      {confirmId === i.id ? (
        <span role="group" aria-label={`Confirm delete ${plain(i.title)}`} className="flex flex-none items-center gap-1.5" onKeyDown={(e) => e.key === "Escape" && setConfirmId(null)}>
          <span className="text-xs font-semibold text-red-700">Delete this issue?</span>
          <Button variant="outline" autoFocus className="text-red-700" aria-label={`Yes, delete ${plain(i.title)}`} onClick={() => remove(i.id)}>
            Yes, delete
          </Button>
          <Button variant="outline" aria-label={`Keep ${plain(i.title)}`} onClick={() => setConfirmId(null)}>
            Keep
          </Button>
        </span>
      ) : (
        <>
          <Button variant="outline" aria-label={`${i.resolved ? "Reopen" : "Solve"} ${plain(i.title)}`} onClick={() => setIssues((xs) => toggleSolved(xs, i.id, session))}>
            {i.resolved ? "Reopen" : "Solve"}
          </Button>
          <Button variant="outline" className="text-red-700" aria-label={`Delete ${plain(i.title)}`} onClick={() => setConfirmId(i.id)}>
            Delete
          </Button>
        </>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {/* On a phone the field takes its own line and the button and search wrap below it; from sm up they share a row. */}
        <MentionField aria-label="Identify a new issue" value={text} onChange={setText} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="Identify a new issue…" wrapperClassName="basis-full sm:basis-0 sm:min-w-[220px]" />
        <Button variant="primary" disabled={!text.trim()} onClick={add}>
          Add issue
        </Button>
        <input aria-label="Search issues" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search issues…" className={cx(inputClass, "w-48 max-sm:w-auto max-sm:flex-1")} />
      </div>
      <RankOverview issues={doc.issues} attendees={attendees} />
      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Open issues">
        {open.map(row)}
        {open.length === 0 && <li className="rounded-[10px] border border-dashed border-line p-4 text-sm text-muted">{query ? "No open issues match." : "No open issues. Nice work."}</li>}
      </ul>
      {solved.length > 0 && (
        <>
          <Button variant="link" className="self-start" aria-expanded={showSolved} onClick={() => setShowSolved((s) => !s)}>
            {showSolved ? "Hide" : "Show"} solved ({solved.length})
          </Button>
          {showSolved && (
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Solved issues">
              {solved.map(row)}
            </ul>
          )}
        </>
      )}
      {active && (
        <section aria-label="Issue detail" className="flex flex-col gap-3 rounded-[10px] border border-line bg-white p-5 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <MentionField aria-label="Issue title" value={active.title} onChange={(v) => patch(active.id, { title: v })} className="min-w-[220px] flex-1 text-lg font-bold" />
            <div className="flex gap-2">
              <Button variant={active.resolved ? "secondary" : "primary"} onClick={() => setIssues((xs) => toggleSolved(xs, active.id, session))}>
                {active.resolved ? "Reopen" : "Solve"}
              </Button>
              <Button
                variant="outline"
                className="text-[#8a1c1c]"
                onClick={() => {
                  setIssues((xs) => xs.filter((i) => i.id !== active.id));
                  setActiveId(null);
                }}
              >
                Delete issue
              </Button>
            </div>
          </div>
          <MentionField multiline aria-label="Discussion notes" value={active.notes ?? ""} onChange={(v) => patch(active.id, { notes: v })} placeholder="Discussion notes: root cause, proposed solution, decisions…" className="min-h-[160px] py-2" />
          <SharedFiles
            meetingKey={meetingKey}
            issueId={active.id}
            files={active.files ?? []}
            onChange={(update) => setIssues((xs) => xs.map((i) => (i.id === active.id ? { ...i, files: update(i.files ?? []) } : i)))}
          />
          <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
            <span className="text-xs text-muted">Convert to:</span>
            <Button variant="outline" onClick={() => edit((d) => ({ ...d, todos: [...d.todos, { id: newItemId(), text: active.title, owner: "—", due: "Next wk", done: false } as Todo] }))}>
              To-Do
            </Button>
            <Button variant="outline" onClick={() => edit((d) => ({ ...d, rocks: [...d.rocks, { id: newItemId(), title: active.title, owner: "Company", status: "on-track", milestones: [] } as Rock] }))}>
              Rock
            </Button>
            <Button variant="outline" onClick={() => edit((d) => ({ ...d, headlines: [...d.headlines, { id: newItemId(), kind: "customer", text: active.title, author: "IDS" } as Headline] }))}>
              Headline
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
