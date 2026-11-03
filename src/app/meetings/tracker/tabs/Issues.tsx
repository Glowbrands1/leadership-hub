"use client";

import { Button, Card, EmptyState, cx } from "@/components/ui";
import { defaultQuarter, fmtDate, newId, type TIssue, type TrackerV2 } from "@/lib/tracker/v2";
import { ItemTools, smallInput, type EditFn } from "../parts";

/** Long-term issues: open ones first, then closed; admins add, edit, close, reopen and delete them. */
export function Issues({ doc, edit, today }: { doc: TrackerV2; edit?: EditFn; today: string }) {
  const open = doc.issues.filter((i) => i.status === "open");
  const closed = doc.issues.filter((i) => i.status === "closed");
  const setIssue = (id: string, patch: Partial<TIssue>) => edit?.((d) => ({ ...d, issues: d.issues.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));

  const list = (title: string, items: TIssue[], testId: string) => (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="m-0 text-base font-bold">{`${title} (${items.length})`}</h3>
      {items.length === 0 && <p className="m-0 text-sm text-muted">None.</p>}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {items.map((x) => (
          <li key={x.id} data-testid={testId}>
            <Card className={cx("flex flex-col gap-2 py-3", x.status === "closed" && !edit && "opacity-80")}>
              {edit ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <input className={cx(smallInput, "min-w-[220px] flex-1")} aria-label="Issue" value={x.text} onChange={(e) => setIssue(x.id, { text: e.target.value })} />
                    <Button variant="outline" onClick={() => setIssue(x.id, { status: x.status === "open" ? "closed" : "open" })}>
                      {x.status === "open" ? "Close" : "Reopen"}
                    </Button>
                    <ItemTools label={x.text || "this issue"} onDelete={() => edit((d) => ({ ...d, issues: d.issues.filter((y) => y.id !== x.id) }))} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input className={cx(smallInput, "w-44")} aria-label={`Owner of ${x.text || "this issue"}`} placeholder="Owner" value={x.owner} onChange={(e) => setIssue(x.id, { owner: e.target.value })} />
                    <input className={cx(smallInput, "w-32")} aria-label={`Quarter of ${x.text || "this issue"}`} placeholder="2026-Q3" value={x.quarter} onChange={(e) => setIssue(x.id, { quarter: e.target.value.toUpperCase() })} />
                    <input className={cx(smallInput, "w-40")} type="date" aria-label={`Added on`} value={/^\d{4}-\d{2}-\d{2}$/.test(x.added) ? x.added : ""} onChange={(e) => setIssue(x.id, { added: e.target.value })} />
                    <input className={cx(smallInput, "min-w-[200px] flex-1")} aria-label={`Notes on ${x.text || "this issue"}`} placeholder="Notes" value={x.notes} onChange={(e) => setIssue(x.id, { notes: e.target.value })} />
                  </div>
                </>
              ) : (
                <>
                  <p className={cx("m-0 font-semibold", x.status === "closed" && "line-through decoration-muted/60")}>{x.text}</p>
                  <p className="m-0 text-xs text-muted">{[x.owner, x.quarter, x.added && `added ${fmtDate(x.added)}`].filter(Boolean).join(" · ")}</p>
                  {x.notes && <p className="m-0 text-sm whitespace-pre-line">{x.notes}</p>}
                </>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-xl font-bold">Long-term issues</h2>
      {doc.issues.length === 0 && !edit && (
        <EmptyState>
          <b className="text-ink">No long-term issues.</b> {"These are the issues kept for the quarterly meeting, separate from each L10's IDS list."}
        </EmptyState>
      )}
      {(doc.issues.length > 0 || edit) && (
        <>
          {list("Open", open, "issue-open")}
          {list("Closed", closed, "issue-closed")}
        </>
      )}
      {edit && (
        <div>
          <Button variant="outline" onClick={() => edit((d) => ({ ...d, issues: [{ id: newId("issue"), text: "", owner: "", quarter: defaultQuarter(d, today), added: today, status: "open", notes: "" }, ...d.issues] }))}>
            Add an issue
          </Button>
          <p className="m-0 mt-1 text-xs text-muted">An issue with no text is left out when you save.</p>
        </div>
      )}
    </div>
  );
}
