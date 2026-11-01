import { Button } from "@/components/ui/button";
import { AGENDA, type AgendaKey, type AgendaSection } from "@/hooks/use-l10-meeting";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";

interface Props {
  activeKey: AgendaKey;
  onPrev: () => void;
  onNext: () => void;
  onExtend: (mins: number) => void;
  elapsedSec: number;
  plannedMin: number;
  agenda?: AgendaSection[];
}

export function SectionNav({ activeKey, onPrev, onNext, onExtend, elapsedSec, plannedMin, agenda = AGENDA }: Props) {
  const i = agenda.findIndex((a) => a.key === activeKey);
  const prev = agenda[i - 1];
  const next = agenda[i + 1];
  const plannedSec = plannedMin * 60;
  const pct = plannedSec > 0 ? Math.min(100, (elapsedSec / plannedSec) * 100) : 0;
  const over = elapsedSec > plannedSec;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3 shadow-[var(--shadow-soft)]">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={onPrev} disabled={!prev} className="min-w-[120px] justify-start">
          <ChevronLeft className="h-3.5 w-3.5" />
          <span className="truncate">{prev ? prev.title.split("·").pop()?.trim() : "Start"}</span>
        </Button>
        <div className="flex flex-1 flex-col gap-1">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Section {i + 1} of {agenda.length}</span>
            <span className="tabular-nums">
              {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, "0")} / {plannedMin}m
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className={"h-full transition-all " + (over ? "bg-destructive" : "bg-primary")}
              style={{ width: pct + "%" }}
            />
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => onExtend(5)} title="Add 5 minutes to this section">
          <Plus className="h-3.5 w-3.5" /> 5m
        </Button>
        <Button size="sm" onClick={onNext} disabled={!next} className="min-w-[120px] justify-end">
          <span className="truncate">{next ? next.title.split("·").pop()?.trim() : "Done"}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
