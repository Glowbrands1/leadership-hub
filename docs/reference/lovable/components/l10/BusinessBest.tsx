import { Button } from "@/components/ui/button";
import type { Attendee } from "@/hooks/use-l10-meeting";
import { Check, CheckCheck } from "lucide-react";

interface Props {
  attendees: Attendee[];
  setAttendees: React.Dispatch<React.SetStateAction<Attendee[]>>;
}

export function BusinessBest({ attendees, setAttendees }: Props) {
  const toggle = (id: string) =>
    setAttendees((a) => a.map((x) => (x.id === id ? { ...x, shared: !x.shared } : x)));

  const markAll = () =>
    setAttendees((a) => a.map((x) => ({ ...x, shared: true })));

  const clearAll = () =>
    setAttendees((a) => a.map((x) => ({ ...x, shared: false })));

  const shared = attendees.filter((a) => a.shared).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between rounded-lg bg-secondary/60 px-4 py-2 text-sm">
        <span className="text-muted-foreground">
          Round-robin — check off each attendee as they share.
        </span>
        <div className="flex items-center gap-2">
          <span className="font-medium text-foreground">
            {shared}/{attendees.length} shared
          </span>
          <Button size="sm" variant="ghost" onClick={clearAll}>Clear</Button>
          <Button size="sm" variant="secondary" onClick={markAll}>
            <CheckCheck className="h-3.5 w-3.5" /> All
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {attendees.map((a) => (
          <button
            key={a.id}
            onClick={() => toggle(a.id)}
            className={
              "flex items-center gap-3 rounded-xl border p-4 text-left shadow-[var(--shadow-soft)] transition-all " +
              (a.shared
                ? "border-primary bg-primary/5"
                : "border-border bg-card hover:bg-secondary/50")
            }
          >
            <div
              className={
                "flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold transition-colors " +
                (a.shared
                  ? "bg-primary text-primary-foreground"
                  : "bg-accent text-accent-foreground")
              }
            >
              {a.shared ? (
                <Check className="h-5 w-5" />
              ) : (
                a.name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-foreground">{a.name}</div>
              <div className="truncate text-xs text-muted-foreground">{a.role}</div>
            </div>
            <span
              className={
                "rounded-full px-2 py-0.5 text-[10px] font-medium " +
                (a.shared
                  ? "bg-primary/10 text-primary"
                  : "bg-secondary text-muted-foreground")
              }
            >
              {a.shared ? "Shared" : "Not yet"}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
