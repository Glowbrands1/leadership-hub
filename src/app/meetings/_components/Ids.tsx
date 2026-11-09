"use client";

import { useState } from "react";
import { Button, cx, inputClass } from "@/components/ui";
import { MentionField, MentionText, useMentionPlain, useMentionRoster } from "@/components/Mentions";
import { FULL_NAMES } from "@/lib/meetings/config";
import { SharedFiles } from "./SharedFiles";
import { canPick, movePick, newItemId, removeIssue, searchIssues, sortIssues, togglePick, toggleSolved, topThree } from "@/lib/meetings/doc";
import type { Headline, Issue, MeetingDoc, Rock, Todo } from "@/lib/meetings/types";

/** "Madeline Patterson" -> "MP"; an email falls back to its name part ("pat.example@x.com" -> "PE"). */
export const initials = (name?: string) =>
  (name ?? "")
    .split("@")[0]
    .split(/[\s._-]+/)
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

/**
 * The full name to show for an issue's "added by". A first name on its own (older issues stored "Marissa") is matched to
 * the one member of this meeting with that first name, else to the hub's known full names, so Marissa and Maddie read
 * ML and MP rather than both "M". Anything that cannot be matched is shown as stored.
 */
export function authorName(addedBy: string, people: readonly { name: string }[] = []): string {
  const name = addedBy.trim();
  if (!name || /\s/.test(name) || name.includes("@")) return name;
  const first = name.toLowerCase();
  const matches = people.filter((p) => p.name.trim().split(/\s+/)[0]?.toLowerCase() === first && /\s/.test(p.name.trim()));
  if (matches.length === 1) return matches[0].name.trim();
  if (matches.length === 0 && FULL_NAMES[name]?.includes(" ")) return FULL_NAMES[name];
  return name;
}

/**
 * Identify, Discuss, Solve. Pick the room's Top 3 (they move to the head of the list in 1, 2, 3 order), open an issue to
 * see its discussion notes right under it, solve, edit, delete, and convert to a to-do, rock or headline. Every new
 * issue carries the initials of the person who added it.
 */
export function Ids({
  doc,
  edit,
  session,
  meetingKey,
  author,
}: {
  doc: MeetingDoc;
  edit: (fn: (d: MeetingDoc) => MeetingDoc) => void;
  session: string;
  meetingKey?: string;
  /** The signed-in person: a new issue is stamped as added by them (full name, so initials read MP, ML). */
  author?: { id?: string; name: string };
}) {
  const plain = useMentionPlain();
  const roster = useMentionRoster();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [showSolved, setShowSolved] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** The row whose Delete was pressed and awaits a second, deliberate press. */
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const setIssues = (fn: (xs: Issue[]) => Issue[]) => edit((d) => ({ ...d, issues: fn(d.issues) }));
  const top = topThree(doc.issues);
  const filtered = searchIssues(sortIssues(doc.issues), query);
  const picked = filtered.filter((i) => top.has(i.id));
  const open = filtered.filter((i) => !i.resolved && !top.has(i.id));
  const solved = filtered.filter((i) => i.resolved);
  const patch = (id: string, p: Partial<Issue>) => setIssues((xs) => xs.map((i) => (i.id === id ? { ...i, ...p } : i)));

  const add = () => {
    const t = text.trim();
    if (!t) return;
    // The meeting's member list has the full name even when the sign-in profile only has an email.
    const by = authorName((author?.id && roster.find((p) => p.id === author.id)?.name) || author?.name || "", roster);
    setIssues((xs) => [...xs, { id: newItemId(), title: t, notes: "", resolved: false, ...(by ? { addedBy: by } : {}) }]);
    setText("");
  };

  const remove = (id: string) => {
    setIssues((xs) => removeIssue(xs, id));
    if (activeId === id) setActiveId(null);
    setConfirmId(null);
  };

  const pickButton = (i: Issue) => {
    const n = top.get(i.id);
    const can = canPick(doc.issues, i.id);
    const hint = i.resolved
      ? "Solved issues cannot be in the Top 3"
      : n
        ? `Top 3, #${n}. Click to take it out.`
        : !can
          ? "The Top 3 is full: take one out or solve one first"
          : "Click to add this issue to the Top 3";
    return (
      <button
        type="button"
        aria-label={n ? `Top 3 #${n}: ${plain(i.title)}. Take out of the Top 3` : `Add to Top 3: ${plain(i.title)}`}
        aria-pressed={!!n}
        title={hint}
        aria-disabled={!can || undefined}
        onClick={() => can && setIssues((xs) => togglePick(xs, i.id))}
        className={cx(
          // One width whether it says "Top 3" or "#1", so the titles line up in both lists.
          "flex h-11 w-[5.25rem] flex-none items-center justify-center rounded-full border-2 px-2 text-sm font-bold whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black",
          n ? "border-bronze bg-gold text-base font-extrabold text-ink" : "border-line bg-cream text-muted hover:bg-white",
          !can && !n && "cursor-not-allowed opacity-50",
        )}
      >
        {n ? `#${n}` : "Top 3"}
      </button>
    );
  };

  const detail = (active: Issue) => (
    <section aria-label="Issue detail" className="flex flex-col gap-3 border-t border-rule pt-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <MentionField aria-label="Issue title" value={active.title} onChange={(v) => patch(active.id, { title: v })} className="min-w-[220px] flex-1 text-lg font-bold" />
        {active.addedBy && <span className="self-center text-xs text-muted">Added by {authorName(active.addedBy, roster)}</span>}
      </div>
      <MentionField multiline autoFocus aria-label="Discussion notes" value={active.notes ?? ""} onChange={(v) => patch(active.id, { notes: v })} placeholder="Discussion notes: root cause, proposed solution, decisions…" className="min-h-[160px] py-2" />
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
        <Button variant="link" className="ml-auto" onClick={() => setActiveId(null)}>
          Close notes
        </Button>
      </div>
    </section>
  );

  const row = (i: Issue) => {
    const n = top.get(i.id);
    const isActive = i.id === activeId;
    return (
      <li key={i.id} className={cx("flex flex-col gap-3 rounded-[10px] border p-2.5 shadow-card", isActive ? "border-bronze bg-sunny" : n ? "border-gold bg-white" : "border-line bg-white")}>
        <div className="flex flex-wrap items-center gap-2">
          {pickButton(i)}
          <button
            type="button"
            aria-expanded={isActive}
            onClick={() => setActiveId(isActive ? null : i.id)}
            className={cx("min-w-[140px] flex-1 text-left text-sm", i.resolved && "text-muted line-through")}
          >
            <span className="font-semibold"><MentionText text={i.title} /></span>
            {(i.files?.length ?? 0) > 0 && <span className="ml-2 text-xs text-muted">📎 {i.files!.length}</span>}
          </button>
          {i.addedBy && (
            <span
              title={`Added by ${authorName(i.addedBy, roster)}`}
              aria-label={`Added by ${authorName(i.addedBy, roster)}`}
              data-testid="added-by"
              className="flex h-8 min-w-8 flex-none items-center justify-center rounded-full border-2 border-bronze bg-sunny px-1.5 text-xs font-extrabold tracking-wide text-ink"
            >
              {initials(authorName(i.addedBy, roster))}
            </span>
          )}
          {n && (
            <span className="flex flex-none gap-0.5">
              <button type="button" aria-label={`Move up: ${plain(i.title)}`} disabled={n === 1} onClick={() => setIssues((xs) => movePick(xs, i.id, -1))} className="size-7 rounded text-muted hover:bg-cream disabled:opacity-30">
                ↑
              </button>
              <button type="button" aria-label={`Move down: ${plain(i.title)}`} disabled={n === top.size} onClick={() => setIssues((xs) => movePick(xs, i.id, 1))} className="size-7 rounded text-muted hover:bg-cream disabled:opacity-30">
                ↓
              </button>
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
        </div>
        {isActive && detail(i)}
      </li>
    );
  };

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
      <section aria-label="Top 3" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="m-0 text-base font-bold">Top 3</h3>
          <span className="text-xs text-muted">Press Top 3 on an issue to work it next. Solve #1 and the rest move up.</span>
        </div>
        {picked.length > 0 ? (
          <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Top 3 issues">
            {picked.map(row)}
          </ol>
        ) : (
          <p className="m-0 rounded-[10px] border border-dashed border-line p-4 text-sm text-muted" data-testid="top-empty">
            {query && top.size ? "No Top 3 issue matches." : "No Top 3 picked yet. Press Top 3 on up to three issues below."}
          </p>
        )}
      </section>
      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Open issues">
        {open.map(row)}
        {open.length === 0 && <li className="rounded-[10px] border border-dashed border-line p-4 text-sm text-muted">{query ? "No open issues match." : top.size ? "Every open issue is in the Top 3." : "No open issues. Nice work."}</li>}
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
    </div>
  );
}
