"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Button, Card, CardTitle, EmptyState, Field, inputClass, Modal } from "@/components/ui";
import { APPROVALS_EVENT, byDepartment, departmentLabel, MAX_REASON, MAX_TEXT, undoable, type HistoryItem, type PendingItem } from "@/lib/brain/approvals";
import { approveAction, autoApproveAction, editAction, loadApprovalsAction, skipAction, undoAction, type Board, type DecisionResult } from "./actions";

type Dialog = { kind: "edit"; item: PendingItem } | { kind: "skip"; item: PendingItem } | { kind: "all"; department: string; items: PendingItem[] } | { kind: "undo"; item: HistoryItem } | { kind: "auto"; department: string } | null;
const unreachable = { ok: false as const, message: "The Hub did not answer. Refresh the list to see what happened." };
/** Other words are the brain's own, from note changes made before it kept this log. */
const ACTION: Record<string, string> = { approve: "Approved", edit: "Edited", skip: "Skipped", undo: "Undo", set_auto_approve: "Auto-approve" };
/** The brain gives up to 100, for the auto-approve switches; this many are shown. */
const SHOWN = 30;
const when = (iso: string | null) => {
  const t = Date.parse(iso ?? "");
  return Number.isNaN(t) ? "" : new Date(t).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

type Loaded = Extract<Board, { ok: true }>;
/** How many of these decisions did not take effect, going by the list read back afterwards. */
const stillWaiting = (board: Loaded, ids: string[]) => board.pending.filter((p) => ids.includes(p.id)).length;
const notUndone = (board: Loaded, ids: string[]) => (ids.includes(undoable(board.history)?.id ?? "") ? 1 : 0);

/** The brain's list is shared with Claude, ChatGPT and Grok: it is read again after every decision and on coming back to the tab. */
export function Approvals({ initial }: { initial: Board }) {
  const [board, setBoard] = useState(initial);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const working = useRef(false);

  const refresh = useCallback(async (): Promise<Board> => {
    const next = await loadApprovalsAction().catch(() => unreachable);
    // A failed read keeps the last list on screen, with the error.
    setBoard((old) => (next.ok || !old.ok ? next : old));
    if (next.ok) window.dispatchEvent(new CustomEvent(APPROVALS_EVENT, { detail: next.pending.length }));
    else setError(next.message);
    return next;
  }, []);

  useEffect(() => {
    if (initial.ok) window.dispatchEvent(new CustomEvent(APPROVALS_EVENT, { detail: initial.pending.length }));
    const back = () => {
      if (document.visibilityState === "visible" && !working.current) void refresh();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [initial, refresh]);

  /**
   * Runs one or more decisions, then reads the list back. The list is the proof: the brain can answer "already skipped"
   * as a success, so an item still waiting was not decided. Stops at the first failure.
   */
  async function run(label: string, ids: string[], act: (id: string) => Promise<DecisionResult>, done: string, notDone = stillWaiting) {
    working.current = true;
    setError(null);
    setMessage("");
    let failure: string | null = null;
    let sent = 0;
    for (const id of ids) {
      setBusy(ids.length > 1 ? `${label} ${sent + 1} of ${ids.length}…` : `${label}…`);
      const res = await act(id).catch(() => unreachable);
      if (!res.ok) {
        failure = res.message;
        break;
      }
      sent += 1;
    }
    const next = await refresh();
    working.current = false;
    setBusy(null);
    const waiting = next.ok ? notDone(next, ids.slice(0, sent)) : 0;
    if (!failure && waiting) failure = `Company Brain did not take ${waiting === 1 ? "that decision" : `${waiting} of those decisions`}: the list below is as it stands now.`;
    if (failure) {
      setError(ids.length > 1 ? `${sent - waiting} of ${ids.length} done, then it stopped. ${failure}` : failure);
      return;
    }
    setDialog(null);
    if (next.ok) setMessage(done);
  }

  const open = (next: Dialog, text = "") => {
    setError(null);
    setMessage("");
    setDraft(text);
    setDialog(next);
  };
  const close = () => !busy && setDialog(null);
  const reload = async () => {
    setError(null);
    setBusy("Refreshing…");
    await refresh();
    setBusy(null);
  };

  if (!board.ok) {
    return (
      <EmptyState action={<Button variant="outline" disabled={!!busy} onClick={reload}>{busy ?? "Try again"}</Button>}>
        <span role="alert">{board.message}</span>
      </EmptyState>
    );
  }

  const setAuto = (department: string, on: boolean) =>
    run("Saving", [department], (d) => autoApproveAction(d, on), `Auto-approve is ${on ? "on" : "off"} for ${departmentLabel(department)}.`, (next) => (next.auto.find((a) => a.department === department)?.on === !on ? 1 : 0));
  const groups = byDepartment(board.pending);
  const last = undoable(board.history);
  const alert = error && <p role="alert" className="m-0 text-sm font-semibold">{error}</p>;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-muted">
          <strong className="text-ink">{board.pending.length} waiting.</strong> What you approve becomes official for everyone using Company Brain in Claude, ChatGPT and Grok.
        </p>
        <Button variant="outline" disabled={!!busy} onClick={reload}>Refresh</Button>
      </div>
      <p role="status" className="m-0 text-sm font-semibold text-bronze-deep empty:hidden">{busy ?? message}</p>
      {!dialog && alert}

      {groups.length === 0 && <EmptyState>Nothing is waiting for approval.</EmptyState>}
      {groups.map(({ department, items }) => (
        <section key={department} aria-label={departmentLabel(department)} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>
              {departmentLabel(department)} <span className="font-medium text-muted">{items.length}</span>
            </CardTitle>
            <Button variant="outline" disabled={!!busy} aria-label={`Approve all in ${departmentLabel(department)}`} onClick={() => open({ kind: "all", department, items })}>
              Approve all in this department
            </Button>
          </div>
          <div className="grid items-start gap-3 min-[1100px]:grid-cols-2">
            {items.map((item) => (
              <Card key={item.id} aria-label={item.title} className="flex flex-col gap-3">
                <div>
                  <h3 className="m-0 text-[15px] font-bold text-balance">{item.title}</h3>
                  <p className="m-0 mt-1 text-xs text-muted">
                    {item.kind === "skill" ? "Skill" : "Note"} · {departmentLabel(item.department)}
                    {item.author && <> · From {item.author}</>}
                    {item.at && <> · {when(item.at)}</>}
                  </p>
                </div>
                <Content item={item} />
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" disabled={!!busy} aria-label={`Approve ${item.title}`} onClick={() => run("Approving", [item.id], approveAction, `Approved: ${item.title}.`)}>
                    Approve
                  </Button>
                  <Button
                    disabled={!!busy || !item.text}
                    title={item.text ? undefined : "This one has no text to edit, only a summary."}
                    aria-label={`Edit ${item.title}`}
                    onClick={() => open({ kind: "edit", item }, item.text)}
                  >
                    Edit
                  </Button>
                  <Button disabled={!!busy} aria-label={`Skip ${item.title}`} onClick={() => open({ kind: "skip", item })}>Skip</Button>
                </div>
              </Card>
            ))}
          </div>
        </section>
      ))}

      <Card aria-label="Auto-approve" className="flex flex-col gap-3">
        <div>
          <CardTitle>Auto-approve</CardTitle>
          <p className="m-0 mt-1 text-sm text-muted">When on, new notes in that department become official without anyone reading them first. Skills, and what is already waiting, still need a decision.</p>
        </div>
        <ul className="m-0 grid list-none gap-x-8 p-0 min-[700px]:grid-cols-2">
          {board.auto.map(({ department, on }) => (
            <li key={department} className="flex items-center justify-between gap-3 border-t border-line/50 py-2 text-sm">
              <span>
                <strong>{departmentLabel(department)}</strong>
                {on === null && <span className="block text-xs text-muted">No change on record, so probably off</span>}
              </span>
              <span role="group" aria-label={`Auto-approve for ${departmentLabel(department)}`} className="flex gap-1">
                <Button variant={on === true ? "primary" : "outline"} aria-pressed={on === true} disabled={!!busy} onClick={() => on !== true && open({ kind: "auto", department })}>On</Button>
                <Button variant={on === false ? "primary" : "outline"} aria-pressed={on === false} disabled={!!busy} onClick={() => on !== false && setAuto(department, false)}>Off</Button>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card aria-label="History" className="flex flex-col gap-3">
        <CardTitle>History</CardTitle>
        {board.historyError ? (
          <p className="m-0 text-sm text-muted">{board.historyError}</p>
        ) : board.history.length === 0 ? (
          <p className="m-0 text-sm text-muted">No decisions yet.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {board.history.slice(0, SHOWN).map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/50 py-2.5 text-sm first:border-t-0">
                <Badge tone={h.undone || h.action === "undo" ? "bad" : h.action === "skip" ? "warn" : "ok"}>{h.undone ? "Undone" : (ACTION[h.action] ?? h.action)}</Badge>
                <span className="min-w-0 flex-1 basis-60 break-words">
                  {h.message}
                  <span className="block text-xs text-muted">
                    {[h.department && departmentLabel(h.department), h.actor, when(h.at)].filter(Boolean).join(" · ")}
                    {h.undone && h.undoneBy && ` · undone by ${h.undoneBy}`}
                  </span>
                </span>
                {h === last && (
                  <Button variant="outline" disabled={!!busy} onClick={() => open({ kind: "undo", item: h })}>Undo</Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {dialog?.kind === "edit" && (
        <Modal
          open
          wide
          title={`Edit: ${dialog.item.title}`}
          onClose={close}
          footer={
            <>
              <Button disabled={!!busy} onClick={close}>Cancel</Button>
              <Button variant="primary" disabled={!!busy || !draft.trim()} onClick={() => run("Saving", [dialog.item.id], (id) => editAction(id, dialog.item.text, draft), `Saved and approved: ${dialog.item.title}.`)}>
                {busy ?? "Save & approve"}
              </Button>
            </>
          }
        >
          <Field label="Text">
            <textarea value={draft} disabled={!!busy} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_TEXT} rows={18} className={`${inputClass} py-3 leading-relaxed`} />
          </Field>
          {alert}
        </Modal>
      )}
      {dialog?.kind === "skip" && (
        <Modal
          open
          title={`Skip “${dialog.item.title}”?`}
          onClose={close}
          footer={
            <>
              <Button disabled={!!busy} onClick={close}>Cancel</Button>
              <Button variant="primary" disabled={!!busy} onClick={() => run("Skipping", [dialog.item.id], (id) => skipAction(id, draft), `Skipped: ${dialog.item.title}.`)}>{busy ?? "Skip"}</Button>
            </>
          }
        >
          <Field label="Reason (optional)">
            <input value={draft} maxLength={MAX_REASON} disabled={!!busy} onChange={(e) => setDraft(e.target.value)} className={inputClass} />
          </Field>
          {alert}
        </Modal>
      )}
      {dialog?.kind === "all" && (
        <Modal
          open
          title={`Approve all ${dialog.items.length} in ${departmentLabel(dialog.department)}?`}
          onClose={close}
          footer={
            <>
              <Button disabled={!!busy} onClick={close}>Cancel</Button>
              <Button
                variant="primary"
                // After a stop, only what is still waiting may be sent again.
                disabled={!!busy || !!error}
                onClick={() => run("Approving", dialog.items.map((i) => i.id), approveAction, `Approved ${dialog.items.length} in ${departmentLabel(dialog.department)}.`)}
              >
                {busy ?? `Approve ${dialog.items.length}`}
              </Button>
            </>
          }
        >
          <p className="m-0 text-sm">Each becomes official straight away. Each can be undone from the history, the latest first.</p>
          <ul className="m-0 max-h-[40vh] list-disc overflow-y-auto pl-5 text-sm">{dialog.items.map((i) => <li key={i.id}>{i.title}</li>)}</ul>
          {alert}
        </Modal>
      )}
      {dialog?.kind === "auto" && (
        <Modal
          open
          title={`Turn on auto-approve for ${departmentLabel(dialog.department)}?`}
          onClose={close}
          footer={
            <>
              <Button disabled={!!busy} onClick={close}>Cancel</Button>
              <Button variant="primary" disabled={!!busy} onClick={() => setAuto(dialog.department, true)}>{busy ?? "Turn on"}</Button>
            </>
          }
        >
          <p className="m-0 text-sm">New notes in this department will become official for everyone without a leader reading them first.</p>
          {alert}
        </Modal>
      )}
      {dialog?.kind === "undo" && (
        <Modal
          open
          title="Undo the last action?"
          onClose={close}
          footer={
            <>
              <Button disabled={!!busy} onClick={close}>Cancel</Button>
              <Button variant="primary" disabled={!!busy} onClick={() => run("Undoing", [dialog.item.id], undoAction, "Undone.", notUndone)}>{busy ?? "Undo"}</Button>
            </>
          }
        >
          <p className="m-0 text-sm">
            {[dialog.item.message, dialog.item.department && departmentLabel(dialog.item.department), dialog.item.actor].filter(Boolean).join(" · ")}
          </p>
          <p className="m-0 text-sm text-muted">Everything goes back to how it was just before.</p>
          {alert}
        </Modal>
      )}
    </>
  );
}

/** The steps when there are any, with the full text behind a toggle; else the text itself, long ones closed to a few lines. */
function Content({ item }: { item: PendingItem }) {
  const body = item.text || item.summary;
  const full = body && (
    <details className="text-sm">
      <summary className="cursor-pointer font-semibold text-bronze-deep">Full text</summary>
      <div className="mt-2 max-h-96 overflow-y-auto break-words whitespace-pre-wrap">{body}</div>
    </details>
  );
  if (item.steps.length) {
    return (
      <>
        <ol className="m-0 list-decimal space-y-1 pl-5 text-sm">{item.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        {full}
      </>
    );
  }
  return body && body.length > 600 ? (
    <>
      <p className="m-0 line-clamp-5 text-sm whitespace-pre-wrap">{body}</p>
      {full}
    </>
  ) : (
    <p className="m-0 text-sm break-words whitespace-pre-wrap">{body}</p>
  );
}
