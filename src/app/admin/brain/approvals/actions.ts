"use server";

import { autoApprove, MAX_REASON, MAX_TEXT, undoable, type HistoryItem, type PendingItem } from "@/lib/brain/approvals";
import { decide, listHistory, listPending, type Decision } from "@/lib/brain/client.server";
import { viewerApprover, viewerBrainAccess } from "@/lib/brain/data.server";

type Refused = { ok: false; message: string };
export type DecisionResult = { ok: true } | Refused;
export type Board =
  | { ok: true; pending: PendingItem[]; auto: { department: string; on: boolean | null }[]; history: HistoryItem[]; /** Why the history is missing, if it is. */ historyError: string | null }
  | Refused;

const refuse = (message: string): Refused => ({ ok: false, message });
const NOT_ALLOWED = refuse("Only the leadership team and Hub admins can decide on suggestions.");
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;

/** The list as it is in the brain this moment. */
export async function loadApprovalsAction(): Promise<Board> {
  if (!(await viewerBrainAccess()).approve) return NOT_ALLOWED;
  const [pending, history] = await Promise.all([listPending(), listHistory()]);
  if (!pending.ok) return pending;
  const past = history.ok ? history.items : [];
  return { ok: true, pending: pending.items, auto: autoApprove(pending.auto, past), history: past, historyError: history.ok ? null : history.message };
}

/** Every decision is sent under the signed-in leader's own name, read from the database, never taken from the page. */
async function send(decision: Decision): ReturnType<typeof decide> {
  const actor = await viewerApprover();
  return actor ? decide(decision, actor) : NOT_ALLOWED;
}

export async function approveAction(id: string): Promise<DecisionResult> {
  return isId(id) ? send({ action: "approve", id }) : refuse("Unknown suggestion.");
}

export async function skipAction(id: string, reason: string): Promise<DecisionResult> {
  if (!isId(id) || typeof reason !== "string") return refuse("Unknown suggestion.");
  if (reason.length > MAX_REASON) return refuse(`Keep the reason under ${MAX_REASON} characters.`);
  return send({ action: "skip", id, ...(reason.trim() ? { reason: reason.trim() } : {}) });
}

/** `original` is the text the person started from: someone else's newer edit is never overwritten. */
export async function editAction(id: string, original: string, text: string): Promise<DecisionResult> {
  if (!isId(id) || typeof text !== "string" || !text.trim()) return refuse("The text cannot be empty.");
  if (text.length > MAX_TEXT) return refuse(`That text is too long: ${MAX_TEXT.toLocaleString("en-US")} characters at most.`);
  if (!(await viewerBrainAccess()).approve) return NOT_ALLOWED;
  const pending = await listPending();
  if (!pending.ok) return pending;
  const now = pending.items.find((p) => p.id === id);
  if (!now) return refuse("Someone has already decided on this one.");
  if (now.text !== original) return refuse("Someone changed this text while you were editing. Copy your changes, close this and open it again.");
  return send({ action: "edit", id, text });
}

/** The brain undoes whatever was done last, by anyone, so this checks that is still the one the person is looking at. */
export async function undoAction(expectedId: string): Promise<DecisionResult> {
  if (!(await viewerBrainAccess()).approve) return NOT_ALLOWED;
  const history = await listHistory();
  if (!history.ok) return history;
  if (!isId(expectedId) || undoable(history.items)?.id !== expectedId) return refuse("Someone has done something else since. Check the history before undoing.");
  const res = await send({ action: "undo" });
  if (res.ok && res.undone !== expectedId) return refuse("Someone else acted at the same moment, so a different action was undone. Check the history.");
  return res;
}

export async function autoApproveAction(department: string, on: boolean): Promise<DecisionResult> {
  if (!isId(department) || typeof on !== "boolean") return refuse("Unknown department.");
  return send({ action: "set_auto_approve", department, on });
}
