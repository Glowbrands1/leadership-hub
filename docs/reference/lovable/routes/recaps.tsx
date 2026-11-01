import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { listRecaps, type StoredRecap } from "@/lib/meeting-sync";
import { MEETINGS } from "@/lib/access";
import { useAuth } from "@/hooks/use-auth";
import { AuthCard } from "@/components/AuthCard";
import { ArrowLeft, FileText } from "lucide-react";

export const Route = createFileRoute("/recaps")({
  head: () => ({
    meta: [
      { title: "Meeting Recaps · L10 Hub" },
      {
        name: "description",
        content:
          "Every concluded L10 meeting: open to-dos, solved issues, cascading message, and average rating.",
      },
      { property: "og:title", content: "Meeting Recaps · L10 Hub" },
      {
        property: "og:description",
        content: "Archive of L10 meeting recaps with open to-dos and cascading messages.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RecapsPage,
});

const meetingName = (key: string) => MEETINGS.find((m) => m.key === key)?.name ?? key;

function fmtDuration(sec: number): string {
  if (!sec) return "—";
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function RecapsPage() {
  const { session, loading } = useAuth();
  const [recaps, setRecaps] = useState<StoredRecap[] | null>(null);

  useEffect(() => {
    if (!session) return;
    listRecaps().then(setRecaps).catch(() => setRecaps([]));
  }, [session]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!session) return <AuthCard />;

  return (
    <div className="min-h-screen bg-background px-6 py-10">
      <div className="mx-auto max-w-4xl">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to meetings
        </Link>
        <h1 className="mt-4 font-serif text-4xl text-foreground">Meeting recaps</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Saved automatically when someone ends a meeting. Shared with everyone on the team.
        </p>

        <div className="mt-8 flex flex-col gap-4">
          {recaps === null && <p className="text-sm text-muted-foreground">Loading recaps…</p>}
          {recaps?.length === 0 && (
            <p className="rounded-xl border border-dashed border-border bg-secondary/30 p-6 text-sm text-muted-foreground">
              No recaps yet. Finish a meeting with “End meeting &amp; save recap” and it will show up here.
            </p>
          )}
          {recaps?.map((r) => (
            <article
              key={r.id}
              className="rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-soft)]"
            >
              <header className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-serif text-2xl text-foreground">{meetingName(r.meeting_key)}</h2>
                <span className="text-xs text-muted-foreground">
                  {new Date(r.held_at).toLocaleString()}
                  {r.created_by ? ` · ended by ${r.created_by}` : ""}
                </span>
              </header>

              <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Attendance</div>
                  <div className="font-serif text-3xl text-foreground">
                    {r.attendees?.length ?? r.attendee_count ?? 0}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Overall rating</div>
                  <div className="font-serif text-3xl text-primary">
                    {r.rating_avg != null ? Number(r.rating_avg).toFixed(1) : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Issues solved</div>
                  <div className="font-serif text-3xl text-foreground">{r.resolved_issues?.length ?? 0}</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Duration</div>
                  <div className="font-serif text-3xl text-foreground">{fmtDuration(r.duration_seconds ?? 0)}</div>
                </div>
              </div>

              {(r.attendees?.length ?? 0) > 0 && (
                <div className="mt-4">
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Attendees</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {r.attendees!.map((a, i) => (
                      <span
                        key={i}
                        className="rounded-full bg-secondary/60 px-2.5 py-1 text-xs text-foreground"
                      >
                        {a.name}
                        {a.rating != null ? ` · ${a.rating}` : ""}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {(r.resolved_issues?.length ?? 0) > 0 && (
                <div className="mt-4">
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
                    IDS topics solved
                  </div>
                  <ul className="mt-1.5 flex flex-col gap-1.5">
                    {r.resolved_issues.map((t, i) => (
                      <li key={i} className="rounded-lg bg-secondary/50 px-3 py-2 text-sm">
                        {t}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {r.open_todos?.length > 0 && (
                <ul className="mt-4 flex flex-col gap-1.5">
                  {r.open_todos.map((t, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between gap-3 rounded-lg bg-secondary/50 px-3 py-2 text-sm"
                    >
                      <span>{t.text}</span>
                      <span className="whitespace-nowrap rounded-full bg-background px-2 py-0.5 text-xs text-muted-foreground">
                        {t.owner} · {t.due}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {r.cascade && (
                <div className="mt-4 rounded-lg border border-border bg-secondary/30 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-muted-foreground">
                    <FileText className="h-3 w-3" /> Cascading message
                  </div>
                  <p className="mt-1 text-sm text-foreground">{r.cascade}</p>
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
