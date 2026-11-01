import { Button } from "@/components/ui/button";
import { fmtTime } from "@/hooks/use-l10-meeting";
import { Pause, Play, RotateCcw } from "lucide-react";

interface Props {
  elapsed: number;
  running: boolean;
  started?: boolean;
  onStart?: () => void;
  onToggle: () => void;
  onReset: () => void;
  name?: string;
  /** Who runs this meeting live. */
  leaderName?: string;
  /** Only the leader drives the shared clock. */
  canControl?: boolean;
}

export function MeetingHeader({ elapsed, running, started = true, onStart, onToggle, onReset, name = "Leadership L10", leaderName, canControl = true }: Props) {
  const today = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return (
    <div className="flex items-center gap-3">
      <div className="hidden flex-col leading-tight lg:flex">
        <span className="font-serif text-lg">{name}</span>
        <span className="text-xs text-muted-foreground">
          {today}
          {leaderName ? ` · Led by ${leaderName}` : ""}
        </span>
      </div>
      {!started ? (
        canControl ? (
          <Button onClick={onStart} className="rounded-full">
            <Play className="h-3.5 w-3.5" /> Start meeting
          </Button>
        ) : (
          <span className="rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground">
            Waiting for {leaderName ?? "the leader"} to start
          </span>
        )
      ) : (
        <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 shadow-[var(--shadow-soft)]">
          <span className="text-xs uppercase tracking-wider text-muted-foreground">Elapsed</span>
          <span className="font-serif text-2xl tabular-nums text-foreground">
            {fmtTime(elapsed)}
          </span>
          {canControl && (
            <>
              <Button size="icon" variant="ghost" onClick={onToggle} className="h-7 w-7">
                {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </Button>
              <Button size="icon" variant="ghost" onClick={onReset} className="h-7 w-7" title="Reset timer">
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}


