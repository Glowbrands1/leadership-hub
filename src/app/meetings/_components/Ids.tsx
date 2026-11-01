"use client";

import { useState } from "react";
import { Button, cx, inputClass } from "@/components/ui";
import { MentionField, MentionText, useMentionPlain } from "@/components/Mentions";
import { SharedFiles } from "./SharedFiles";
import { canRank, cycleRank, newItemId, searchIssues, sortIssues, toggleSolved } from "@/lib/meetings/doc";
import type { Headline, Issue, MeetingDoc, Rock, Todo } from "@/lib/meetings/types";

const initials = (name?: string) => (name ?? "").split(" ").map((n) => n[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();

/** Identify, Discuss, Solve. Rank 1–3, solve, edit, delete, and convert to a to-do, rock or headline. */
export function Ids({ doc, edit, session, meetingKey }: { doc: MeetingDoc; edit: (fn: (d: MeetingDoc) => MeetingDoc) => void; session: string; meetingKey?: string }) {
  const plain = useMentionPlain();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [showSolved, setShowSolved] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** The row whose Delete was pressed and awaits a second, deliberate press. */
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const setIssues = (fn: (xs: Issue[]) => Issue[]) => edit((d) => ({ ...d, issues: fn(d.issues) }));
  const filtered = searchIssues(sortIssues(doc.issues), query);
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
    <li key={i.id} className={cx("flex items-center gap-2 rounded-[10px] border p-2.5 shadow-card", i.id === activeId ? "border-bronze bg-sunny" : "border-line bg-white")}>
      {(() => {
        const can = canRank(doc.issues, i.id);
        const hint = i.resolved ? "Solved issues are not ranked" : !can ? "The top 3 are taken: clear one first" : i.rank ? "Click for the next rank (1, 2, 3, then none)" : "Click to rank 1, 2, 3";
        return (
          <button
            type="button"
            aria-label={`Rank this issue (currently ${i.rank ?? "none"}): ${plain(i.title)}`}
            title={hint}
            aria-disabled={!can || undefined}
            onClick={() => can && setIssues((xs) => cycleRank(xs, i.id))}
            className={cx(
              "flex flex-none items-center justify-center rounded-full border-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black",
              i.rank ? "size-11 border-ink bg-gold text-xl font-extrabold text-ink" : "h-11 min-w-16 border-line bg-cream px-3 text-muted hover:bg-white",
              !can && !i.rank && "cursor-not-allowed opacity-50",
            )}
          >
            {i.rank ?? "Rank"}
          </button>
        );
      })()}
      <button type="button" onClick={() => setActiveId(i.id === activeId ? null : i.id)} className={cx("min-w-0 flex-1 text-left text-sm", i.resolved && "text-muted line-through")}>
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
        <MentionField aria-label="Identify a new issue" value={text} onChange={setText} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="Identify a new issue…" className="min-w-[220px] flex-1" />
        <Button variant="primary" disabled={!text.trim()} onClick={add}>
          Add issue
        </Button>
        <input aria-label="Search issues" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search issues…" className={cx(inputClass, "w-48")} />
      </div>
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
