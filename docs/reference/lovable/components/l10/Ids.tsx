import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Issue, IssueFile, Todo, Rock, Headline } from "@/hooks/use-l10-meeting";
import { supabase } from "@/integrations/supabase/client";
import { FULL_NAMES, type Person } from "@/lib/access";
import {
  Check,
  ListChecks,
  Loader2,
  Newspaper,
  Paperclip,
  Plus,
  Target,
  Trash2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

interface Props {
  issues: Issue[];
  setIssues: React.Dispatch<React.SetStateAction<Issue[]>>;
  setTodos: React.Dispatch<React.SetStateAction<Todo[]>>;
  setRocks: React.Dispatch<React.SetStateAction<Rock[]>>;
  setHeadlines: React.Dispatch<React.SetStateAction<Headline[]>>;
  currentUser?: string | null;
  meetingKey: string;
}

const BUCKET = "ids-files";
const MAX_BYTES = 25 * 1024 * 1024;
const uid = () => Math.random().toString(36).slice(2, 10);

const initialsOf = (name?: string | null) => {
  // Map short names (e.g. "Maddie") to full names so initials show CB/MP/ML.
  const resolved = (name && (FULL_NAMES[name as Person] ?? name)) ?? "";
  return resolved
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase())
    .slice(0, 2)
    .join("");
};

export function Ids({
  issues,
  setIssues,
  setTodos,
  setRocks,
  setHeadlines,
  currentUser,
  meetingKey,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);


  const sorted = useMemo(
    // Top-3 ranked issues float to the top in rank order (1, 2, 3); unranked
    // open issues keep their added order below them; solved ones drop to the bottom.
    () =>
      [...issues].sort((a, b) => {
        if (a.resolved !== b.resolved) return Number(a.resolved) - Number(b.resolved);
        const ra = a.rank ?? Infinity;
        const rb = b.rank ?? Infinity;
        return ra - rb;
      }),
    [issues],
  );

  const open = useMemo(() => sorted.filter((i) => !i.resolved), [sorted]);
  const solved = useMemo(() => sorted.filter((i) => i.resolved), [sorted]);
  const [showSolved, setShowSolved] = useState(false);
  const visible = showSolved ? sorted : open;
  const [selected, setSelected] = useState<string | null>(open[0]?.id ?? null);
  const [newTitle, setNewTitle] = useState("");


  const active = visible.find((i) => i.id === selected) ?? visible[0];

  /** Toggle an issue in/out of the top 3: click to take the next free slot, click again to clear it. */
  const cycleRank = (id: string) =>
    setIssues((xs) => {
      const current = xs.find((x) => x.id === id)?.rank;
      if (current) return xs.map((x) => (x.id === id ? { ...x, rank: undefined } : x));
      const taken = new Set(
        xs.filter((x) => x.id !== id && !x.resolved && x.rank).map((x) => x.rank!),
      );
      const next = [1, 2, 3].find((n) => !taken.has(n));
      if (!next) return xs;
      return xs.map((x) => (x.id === id ? { ...x, rank: next } : x));
    });

  const resolve = (id: string) => {
    setIssues((xs) => xs.map((x) => (x.id === id ? { ...x, resolved: !x.resolved, rank: undefined } : x)));
    setSelected(null);
  };

  const remove = (id: string) => {
    setIssues((xs) => xs.filter((x) => x.id !== id));
    setSelected(null);
  };

  const rename = (id: string, title: string) =>
    setIssues((xs) => xs.map((x) => (x.id === id ? { ...x, title } : x)));

  const notes = (id: string, notes: string) =>
    setIssues((xs) => xs.map((x) => (x.id === id ? { ...x, notes } : x)));

  const add = () => {
    if (!newTitle.trim()) return;
    const id = uid();
    setIssues((xs) => [...xs, { id, title: newTitle.trim(), notes: "", resolved: false, addedBy: currentUser ?? undefined }]);
    setSelected(id);
    setNewTitle("");
  };

  /** Upload files and attach them to an issue so every attendee can open them. */
  const upload = async (issueId: string, list: FileList | null) => {
    if (!list || list.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(list)) {
        if (file.size > MAX_BYTES) {
          toast.error(`${file.name} is larger than 25MB.`);
          continue;
        }
        const path = `${meetingKey}/${issueId}/${uid()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
        const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
          cacheControl: "3600",
          upsert: false,
        });
        if (error) {
          toast.error(`Couldn't upload ${file.name}: ${error.message}`);
          continue;
        }
        const attachment: IssueFile = {
          path,
          name: file.name,
          size: file.size,
          uploadedBy: currentUser ?? undefined,
        };
        setIssues((xs) =>
          xs.map((x) => (x.id === issueId ? { ...x, files: [...(x.files ?? []), attachment] } : x)),
        );
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  /** Open a shared file in a new tab via a short-lived signed link. */
  const openFile = async (f: IssueFile) => {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(f.path, 3600);
    if (error || !data?.signedUrl) {
      toast.error(error?.message ?? "Couldn't open that file.");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  const removeFile = async (issueId: string, f: IssueFile) => {
    await supabase.storage.from(BUCKET).remove([f.path]);
    setIssues((xs) =>
      xs.map((x) =>
        x.id === issueId ? { ...x, files: (x.files ?? []).filter((y) => y.path !== f.path) } : x,
      ),
    );
  };





  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-border bg-secondary/30 p-2">
          <Input
            placeholder="Identify a new issue…"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            className="bg-background"
          />
          <Button size="icon" variant="secondary" onClick={add}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <ul className="flex flex-col gap-2">
          {visible.length === 0 && (
            <li className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
              No open issues — everything's been solved.
            </li>
          )}
          {visible.map((i) => {
            const ranked = !i.resolved && !!i.rank;

            return (
              <li
                key={i.id}
                onClick={() => setSelected(i.id)}
                className={
                  "flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors " +
                  (active?.id === i.id
                    ? "border-primary bg-primary/5"
                    : "border-border bg-card hover:bg-secondary/50") +
                  (i.resolved ? " opacity-60" : "")
                }
              >
                <button
                  title={ranked ? "Remove from top 3" : "Mark as a top 3 issue"}
                  onClick={(e) => {
                    e.stopPropagation();
                    cycleRank(i.id);
                  }}
                  className={
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-sm font-semibold tabular-nums " +
                    (ranked
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "border-dashed border-border bg-secondary text-muted-foreground")
                  }
                >
                  {i.rank ?? "–"}
                </button>
                <span className={"flex-1 text-sm " + (i.resolved ? "line-through" : "")}>
                  {i.title}
                </span>
                {(i.files?.length ?? 0) > 0 && (
                  <span
                    title={`${i.files!.length} file(s) attached`}
                    className="flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-muted-foreground"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    {i.files!.length}
                  </span>
                )}
                {i.addedBy && (
                  <span
                    title={`Added by ${i.addedBy}`}
                    className="flex h-6 min-w-6 items-center justify-center rounded-full border border-border bg-secondary px-1.5 text-[10px] font-semibold text-muted-foreground"
                  >
                    {initialsOf(i.addedBy)}
                  </span>
                )}

                <button
                  title={i.resolved ? "Reopen issue" : "Solve issue"}
                  onClick={(e) => {
                    e.stopPropagation();
                    resolve(i.id);
                  }}
                  className={
                    "shrink-0 rounded-md px-2 py-1 text-xs font-medium transition-colors " +
                    (i.resolved
                      ? "text-muted-foreground hover:bg-secondary"
                      : "text-primary hover:bg-primary/10")
                  }
                >
                  <span className="flex items-center gap-1">
                    <Check className="h-3.5 w-3.5" />
                    {i.resolved ? "Reopen" : "Solve"}
                  </span>
                </button>


              </li>
            );
          })}
        </ul>
        {solved.length > 0 && (
          <button
            onClick={() => setShowSolved((s) => !s)}
            className="self-start text-xs font-medium text-muted-foreground underline-offset-4 hover:underline"
          >
            {showSolved ? "Hide" : "Show"} solved ({solved.length})
          </button>
        )}

      </div>

      {active && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <Input
                value={active.title}
                onChange={(e) => rename(active.id, e.target.value)}
                aria-label="Issue title"
                placeholder="Issue title…"
                className="border-transparent bg-transparent px-0 font-serif text-2xl leading-tight text-foreground shadow-none hover:border-input focus-visible:bg-background focus-visible:px-2"
              />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant={active.resolved ? "secondary" : "default"}
                onClick={() => resolve(active.id)}
              >
                <Check className="h-4 w-4" />
                {active.resolved ? "Reopen" : "Solve"}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Delete issue"
                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                onClick={() => remove(active.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <Textarea
            placeholder="Discussion notes — root cause, proposed solution, decisions…"
            value={active.notes}
            onChange={(e) => notes(active.id, e.target.value)}
            className="min-h-[180px] bg-background"
          />
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Shared files {(active.files?.length ?? 0) > 0 && `(${active.files!.length})`}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => upload(active.id, e.target.files)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Paperclip className="h-3.5 w-3.5" />
                )}
                {uploading ? "Uploading…" : "Attach file"}
              </Button>
            </div>
            {(active.files?.length ?? 0) === 0 ? (
              <p className="text-xs text-muted-foreground">
                Attach a document, screenshot or spreadsheet — every attendee can open it during the
                meeting.
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {active.files!.map((f) => (
                  <li
                    key={f.path}
                    className="flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1.5"
                  >
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <button
                      onClick={() => openFile(f)}
                      className="flex-1 truncate text-left text-sm text-foreground underline-offset-4 hover:underline"
                    >
                      {f.name}
                    </button>
                    {f.size != null && (
                      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                        {(f.size / 1024 / 1024).toFixed(f.size > 1024 * 1024 ? 1 : 2)} MB
                      </span>
                    )}
                    <button
                      title="Remove file"
                      onClick={() => removeFile(active.id, f)}
                      className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <span className="text-xs text-muted-foreground">Convert to:</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setTodos((t) => [
                  ...t,
                  { id: uid(), text: active.title, owner: "—", due: "Next wk", done: false },
                ])
              }
            >
              <ListChecks className="h-3.5 w-3.5" /> To-Do
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setRocks((r) => [
                  ...r,
                  { id: uid(), title: active.title, owner: "Company", status: "on-track", milestones: [] },
                ])
              }
            >
              <Target className="h-3.5 w-3.5" /> Rock
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setHeadlines((h) => [
                  ...h,
                  { id: uid(), kind: "customer", text: active.title, author: "IDS" },
                ])
              }
            >
              <Newspaper className="h-3.5 w-3.5" /> Headline
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
