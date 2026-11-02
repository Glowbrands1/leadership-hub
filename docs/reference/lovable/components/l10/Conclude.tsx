import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Attendee, Recap, Todo } from "@/hooks/use-l10-meeting";
import { CheckCircle2, FileText, Loader2 } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

interface Props {
  attendees: Attendee[];
  setAttendees: React.Dispatch<React.SetStateAction<Attendee[]>>;
  todos: Todo[];
  cascade: string;
  setCascade: (v: string) => void;
  onEndMeeting: () => Promise<Recap>;
  recaps: Recap[];
}


export function Conclude({
  attendees,
  setAttendees,
  todos,
  cascade,
  setCascade,
  onEndMeeting,
  recaps,
}: Props) {
  const [ending, setEnding] = useState(false);
  const rate = (id: string, rating: number) =>
    setAttendees((a) => a.map((x) => (x.id === id ? { ...x, rating } : x)));

  const end = async () => {
    if (ending) return;
    setEnding(true);
    try {
      await onEndMeeting();
      toast.success("Meeting concluded", { description: "Recap saved for the whole team." });
    } catch (e) {
      toast.error("Couldn't save the recap", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setEnding(false);
    }
  };


  const rated = attendees.filter((a) => a.rating != null);
  const avg = useMemo(() => {
    if (rated.length === 0) return null;
    return (rated.reduce((sum, a) => sum + (a.rating ?? 0), 0) / rated.length).toFixed(1);
  }, [rated]);

  const openTodos = todos.filter((t) => !t.done);
  const lastRecap = recaps[0];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
          <h3 className="font-serif text-2xl text-foreground">Recap</h3>
          <p className="text-xs text-muted-foreground">
            Outstanding to-dos leaving this meeting
          </p>
          <ul className="mt-3 flex flex-col gap-1.5">
            {openTodos.length === 0 && (
              <li className="text-sm text-muted-foreground">No open to-dos. Nice work.</li>
            )}
            {openTodos.map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between rounded-lg bg-secondary/50 px-3 py-2 text-sm"
              >
                <span>{t.text}</span>
                <span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted-foreground">
                  {t.owner} · {t.due}
                </span>
              </li>
            ))}
          </ul>
          <h4 className="mt-6 font-serif text-lg text-foreground">Cascading message</h4>
          <Textarea
            value={cascade}
            onChange={(e) => setCascade(e.target.value)}
            className="mt-2 min-h-[100px] bg-background"
          />
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-end justify-between">
            <div>
              <h3 className="font-serif text-2xl text-foreground">Ratings</h3>
              <p className="text-xs text-muted-foreground">1 = poor, 10 = great</p>
            </div>
            <div className="text-right">
              <div className="font-serif text-4xl tabular-nums text-primary">
                {avg ?? "—"}
              </div>
              <div className="text-xs text-muted-foreground">
                avg · {rated.length}/{attendees.length}
              </div>
            </div>
          </div>
          <ul className="mt-4 flex flex-col gap-3">
            {attendees.map((a) => (
              <li key={a.id} className="flex items-center gap-3">
                <span className="w-32 truncate text-sm text-foreground">{a.name}</span>
                <div className="flex flex-1 items-center gap-1">
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                    <button
                      key={n}
                      onClick={() => rate(a.id, n)}
                      className={
                        "h-7 flex-1 rounded text-xs font-medium transition-colors " +
                        (a.rating === n
                          ? "bg-primary text-primary-foreground"
                          : a.rating != null && n <= (a.rating ?? 0)
                            ? "bg-accent/70 text-accent-foreground"
                            : "bg-secondary text-muted-foreground hover:bg-accent/40")
                      }
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
        <div>
          <div className="font-serif text-lg text-foreground">Ready to close out?</div>
          <div className="text-xs text-muted-foreground">
            Saves a recap with open to-dos, resolved issues, cascade, and ratings — stored for the
            whole team on the{" "}
            <Link to="/recaps" className="underline">
              Meeting recaps
            </Link>{" "}
            page.
          </div>
        </div>
        <Button onClick={end} disabled={ending}>
          {ending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {ending ? "Saving…" : "End meeting & save recap"}
        </Button>

      </div>

      {lastRecap && (
        <div className="rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" />
            <h4 className="font-serif text-xl text-foreground">Latest recap</h4>
            <span className="text-xs text-muted-foreground">
              {new Date(lastRecap.date).toLocaleString()}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                Open to-dos
              </div>
              <div className="font-serif text-3xl text-foreground">{lastRecap.newTodos.length}</div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                Issues solved
              </div>
              <div className="font-serif text-3xl text-foreground">
                {lastRecap.resolvedIssues.length}
              </div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                Avg rating
              </div>
              <div className="font-serif text-3xl text-primary">
                {lastRecap.ratingAvg?.toFixed(1) ?? "—"}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
