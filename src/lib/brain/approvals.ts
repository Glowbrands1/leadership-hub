/**
 * The Company Brain's approval list as the Hub shows it. Pure. The shapes are pendingByDepartment and ApprovalLog in the
 * brain's src/lib/approvals.ts and approval-journal.ts.
 */
export interface PendingItem {
  id: string;
  department: string;
  kind: "skill" | "note";
  title: string;
  author: string | null;
  at: string | null;
  /** The whole text (a skill's full SKILL.md), which Edit starts from. Empty when there is nothing to edit, only `summary`. */
  text: string;
  /** The numbered steps of a skill, read from its text. */
  steps: string[];
  summary: string;
}

export interface HistoryItem {
  id: string;
  action: string;
  department: string | null;
  actor: string | null;
  message: string;
  at: string | null;
  undoneBy: string | null;
  undone: boolean;
}

/** Limits the brain sets. */
export const MAX_TEXT = 20_000;
export const MAX_REASON = 400;
export const MAX_HISTORY = 100;

const APPROVERS = ["curt bowen", "marissa lempka", "madeline patterson"];
export const isNamedApprover = (name: string | null) => !!name && APPROVERS.includes(name.trim().toLowerCase());

/** SHARED_DEPARTMENTS in the brain. It lists only departments with something waiting, so the rest are named here. */
const DEPARTMENTS = ["Leadership", "People-HR", "Ops-Sun-Tan-City", "Ops-Buff-City-Soap", "Finance-Accounting", "Marketing", "Training-AI", "SOPs", "Team-Skills", "Maintenance"];
/** "Ops-Sun-Tan-City" as people say it. */
export const departmentLabel = (d: string) => d.replace(/-/g, " ");

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const rows = (v: unknown): Row[] | null => (Array.isArray(v) && v.every(isRow) ? v : null);
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
/** Postgres writes "2026-12-30 15:04:05.12+00", which not every browser reads. */
const time = (v: unknown) => text(v)?.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00") ?? null;

export function stepsOf(skillMd: string): string[] {
  const section = /^##\s+Steps\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(skillMd)?.[1] ?? "";
  return [...section.matchAll(/^\s*\d+[.)]\s+(.+)$/gm)].map((m) => m[1].trim());
}

export interface Pending {
  items: PendingItem[];
  /** Auto-approve, for the departments the brain listed. */
  auto: Record<string, boolean>;
}

/** Null when the answer is not a list the Hub can read: better an error than an approval list with holes in it. */
export function parsePending(data: Row): Pending | null {
  const departments = rows(data.departments);
  if (!departments) return null;
  const out: Pending = { items: [], auto: {} };
  for (const d of departments) {
    const department = text(d.department);
    const skills = rows(d.skills);
    const notes = rows(d.notes);
    if (!department || !skills || !notes || typeof d.auto_approve !== "boolean") return null;
    out.auto[department] = d.auto_approve;
    for (const row of [...skills, ...notes]) {
      const id = text(row.id);
      if (!id) return null;
      const kind = skills.includes(row) ? "skill" : "note";
      const body = text(row.text) ?? "";
      const summary = text(row.summary) ?? "";
      out.items.push({ id, department, kind, title: text(row.title) ?? "Untitled", author: text(row.author), at: time(row.created_at), text: body, steps: kind === "skill" ? stepsOf(body) : [], summary });
    }
  }
  return out;
}

/** The brain's messages carry its own ids ("Skipped sug_1f…: duplicate") and, for edits, the changed lines after the first. */
export const plainMessage = (message: string) => message.split("\n")[0].replace(/ (?:Suggestion )?(?:on )?(?:sug|edit)_[\w-]+(?: approved\.)?/g, "").trim();

/** In the brain's order, newest first. */
export function parseHistory(data: Row): HistoryItem[] | null {
  const list = rows(data.history);
  if (!list) return null;
  const items: HistoryItem[] = [];
  for (const row of list) {
    const id = text(row.id);
    const action = text(row.action);
    if (!id || !action) return null;
    items.push({ id, action, department: text(row.department), actor: text(row.actor), message: plainMessage(text(row.message) ?? ""), at: time(row.created_at), undone: !!row.undone_at, undoneBy: text(row.undone_by) });
  }
  return items;
}

/**
 * What the brain's Undo would take back: its latest logged action, of any kind, by anyone. Older note changes from before
 * the log (ids not starting "act_") are shown in the history but are not offered.
 */
export const undoable = (history: HistoryItem[]) => history.find((h) => h.id.startsWith("act_") && h.action !== "undo" && !h.undone) ?? null;

/**
 * Auto-approve for every department. The brain says only for departments with something waiting; for the others the last
 * change in the history tells, and null means it does not go back far enough to say.
 */
export function autoApprove(auto: Record<string, boolean>, history: HistoryItem[]): { department: string; on: boolean | null }[] {
  const known = new Set([...DEPARTMENTS, ...Object.keys(auto)]);
  const logged = history.filter((h) => h.action === "set_auto_approve" && !h.undone && h.department);
  for (const h of logged) known.add(h.department!);
  return [...known].sort().map((department) => {
    const said = /is now (on|off)\b/.exec(logged.find((h) => h.department === department)?.message ?? "")?.[1];
    return { department, on: auto[department] ?? (said ? said === "on" : null) };
  });
}

export function byDepartment(items: PendingItem[]): { department: string; items: PendingItem[] }[] {
  const groups = new Map<string, PendingItem[]>();
  for (const item of items) groups.set(item.department, [...(groups.get(item.department) ?? []), item]);
  return [...groups].map(([department, list]) => ({ department, items: list })).sort((a, b) => a.department.localeCompare(b.department));
}

/** Tells the sidebar's badge the new count after a decision (a browser event; `detail` is the count). */
export const APPROVALS_EVENT = "brain-approvals";
