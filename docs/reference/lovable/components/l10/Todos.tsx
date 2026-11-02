import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { Todo } from "@/hooks/use-l10-meeting";
import { AlertTriangle, AtSign, Plus, Trash2 } from "lucide-react";
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";

interface Props {
  todos: Todo[];
  setTodos: React.Dispatch<React.SetStateAction<Todo[]>>;
  people?: string[];
}

const KNOWN = [
  "Curt Bowen",
  "Marissa Lempka",
  "Madeline Patterson",
  "Curt",
  "Marissa",
  "Maddie",
  "DJ",
  "Sarah",
  "Rachael",
  "Colene",
  "Cory",
  "Caden",
  "Jon",
  "Crystal",
  "Amber",
];

export interface TodosHandle {
  focusNew: () => void;
}

function initials(name: string) {
  return name.split(" ").map((n) => n[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
}

// Parse `@Name` from text against candidates; returns { cleanedText, owner? }
function parseMention(raw: string, candidates: string[]) {
  const m = raw.match(/@([A-Za-z][A-Za-z\-']{0,30})/);
  if (!m) return { text: raw, owner: undefined as string | undefined };
  const tag = m[1].toLowerCase();
  const match = candidates.find((p) => p.toLowerCase().startsWith(tag));
  if (!match) return { text: raw, owner: undefined };
  const cleaned = raw.replace(m[0], "").replace(/\s{2,}/g, " ").trim();
  return { text: cleaned, owner: match };
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function isOverdue(t: Todo) {
  if (t.done || !t.dueDate) return false;
  return t.dueDate < todayISO();
}

export const Todos = forwardRef<TodosHandle, Props>(function Todos({ todos, setTodos, people }, ref) {
  const [text, setText] = useState("");
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState<string>("");
  const inputRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({
    focusNew: () => inputRef.current?.focus(),
  }));

  const candidates = people && people.length ? people : KNOWN;

  const toggle = (id: string) =>
    setTodos((t) => t.map((x) => (x.id === id ? { ...x, done: !x.done } : x)));

  const remove = (id: string) => setTodos((t) => t.filter((x) => x.id !== id));

  const add = () => {
    if (!text.trim()) return;
    const parsed = parseMention(text.trim(), candidates);
    const finalOwner = owner.trim() || parsed.owner || "—";
    setTodos((t) => [
      ...t,
      {
        id: Math.random().toString(36).slice(2, 10),
        text: parsed.text || text.trim(),
        owner: finalOwner,
        due: due
          ? new Date(due + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })
          : "Next wk",
        dueDate: due || undefined,
        done: false,
      },
    ]);
    setText("");
    setOwner("");
    setDue("");
  };

  // Sort: overdue first → open → done
  const sorted = useMemo(() => {
    return [...todos].sort((a, b) => {
      const rank = (t: Todo) => (t.done ? 2 : isOverdue(t) ? 0 : 1);
      return rank(a) - rank(b);
    });
  }, [todos]);

  const openCount = todos.filter((t) => !t.done).length;
  const overdueCount = todos.filter(isOverdue).length;

  // Hint parsing preview
  const preview = text ? parseMention(text, candidates) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-muted-foreground">
          {openCount} open · Target: 90% complete each week
        </span>
        {overdueCount > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-3 w-3" /> {overdueCount} overdue
          </span>
        )}
      </div>
      <ul className="flex flex-col gap-2">
        {sorted.map((t) => {
          const overdue = isOverdue(t);
          return (
            <li
              key={t.id}
              className={
                "flex items-center gap-3 rounded-xl border p-3 shadow-[var(--shadow-soft)] transition-colors " +
                (t.done
                  ? "border-border bg-card opacity-60"
                  : overdue
                    ? "border-amber-500/50 bg-amber-500/5"
                    : "border-border bg-card")
              }
            >
              <Checkbox checked={t.done} onCheckedChange={() => toggle(t.id)} />
              <span
                className={
                  "flex h-7 w-7 flex-none items-center justify-center rounded-full text-[10px] font-semibold " +
                  (overdue ? "bg-amber-500/20 text-amber-700 dark:text-amber-400" : "bg-accent text-accent-foreground")
                }
                title={t.owner}
              >
                {initials(t.owner)}
              </span>
              <span
                className={
                  "flex-1 text-sm " + (t.done ? "line-through text-muted-foreground" : "text-foreground")
                }
              >
                {t.text}
                {!t.done && (t.carryCount ?? 0) > 0 && (
                  <span
                    className="ml-2 rounded-full border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground"
                    title="Number of meetings this to-do has rolled over"
                  >
                    carried {t.carryCount}w
                  </span>
                )}
                {t.escalated && (
                  <span className="ml-2 rounded-full border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                    dropped to issues
                  </span>
                )}
              </span>
              <span className="hidden rounded-full bg-secondary px-2.5 py-0.5 text-xs text-secondary-foreground sm:inline">
                {t.owner}
              </span>

              <span
                className={
                  "text-xs tabular-nums " +
                  (overdue ? "font-semibold text-amber-700 dark:text-amber-400" : "text-muted-foreground")
                }
              >
                {overdue ? "Overdue" : t.due}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 flex-none text-muted-foreground hover:text-destructive"
                aria-label="Delete to-do"
                title="Delete to-do"
                onClick={() => remove(t.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-col gap-2 rounded-xl border border-dashed border-border bg-secondary/30 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            ref={inputRef}
            placeholder="New to-do… try @Marissa or @DJ"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            className="min-w-[240px] flex-1 bg-background"
          />
          <Input
            placeholder="Owner (optional)"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
            className="w-40 bg-background"
          />
          <Input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            className="w-40 bg-background"
          />
          <Button onClick={add} variant="secondary">
            <Plus className="h-4 w-4" /> Add
          </Button>
        </div>
        {preview?.owner && (
          <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <AtSign className="h-3 w-3" /> Owner will be set to
            <span className="font-medium text-foreground">{preview.owner}</span>
          </div>
        )}
      </div>
    </div>
  );
});
