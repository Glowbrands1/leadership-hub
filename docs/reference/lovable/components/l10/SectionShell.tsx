import { fmtTime } from "@/hooks/use-l10-meeting";
import { Clock } from "lucide-react";
import type { ReactNode } from "react";

interface Props {
  title: string;
  planned: number;
  elapsed: number;
  intro?: string;
  children: ReactNode;
}

export function SectionShell({ title, planned, elapsed, intro, children }: Props) {
  const over = elapsed > planned * 60;
  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="font-serif text-4xl leading-tight text-foreground">{title}</h1>
          {intro && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{intro}</p>}
        </div>
        <div
          className={
            "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm tabular-nums " +
            (over
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-border bg-secondary text-secondary-foreground")
          }
        >
          <Clock className="h-3.5 w-3.5" />
          {fmtTime(elapsed)} <span className="text-muted-foreground">/ {planned}m</span>
        </div>
      </header>
      {children}
    </section>
  );
}
