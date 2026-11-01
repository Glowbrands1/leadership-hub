import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { AuthCard } from "@/components/AuthCard";
import { MEETINGS } from "@/lib/access";
import { resetMeetingSession } from "@/lib/meeting-sync";
import { ArrowLeft, CheckCircle2, FileText, Loader2, PlayCircle } from "lucide-react";

export const Route = createFileRoute("/meeting-over/$key")({
  head: ({ params }) => {
    const m = MEETINGS.find((x) => x.key === params.key);
    const title = m ? `${m.name} is over · L10 Hub` : "Meeting over · L10 Hub";
    const desc = "This L10 meeting has ended. Thanks for joining — the recap has been saved.";
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  component: MeetingOverPage,
});

function MeetingOverPage() {
  const { key } = Route.useParams();
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<"new" | "reopen" | null>(null);
  const meeting = MEETINGS.find((m) => m.key === key);

  const run = async (mode: "new" | "reopen") => {
    if (busy) return;
    setBusy(mode);
    try {
      // Fresh start clears ratings and Business Best; reopen keeps them.
      await resetMeetingSession(key, mode === "new");
      navigate({ to: "/meeting/$key", params: { key } });
    } catch (e) {
      toast.error("Couldn't start the meeting", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setBusy(null);
    }
  };

  const startNew = () => void run("new");
  const reopen = () => void run("reopen");


  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!session) return <AuthCard />;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-10 text-center shadow-[var(--shadow-soft)]">
        <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
        <h1 className="mt-4 font-serif text-4xl text-foreground">This meeting is now over</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Thank you for joining{meeting ? ` ${meeting.name}` : ""}. The recap — attendance, rating,
          solved issues, and how long it ran — has been saved for the whole team.
        </p>

        <div className="mt-8 rounded-xl border border-primary/30 bg-primary/5 p-5 text-left">
          <div className="font-serif text-xl text-foreground">Start a new meeting</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Opens {meeting ? meeting.name : "this meeting"} again with a clean slate — ratings and
            Business Best check-offs reset. Scorecard, rocks, to-dos and issues carry over.
          </p>
          <Button className="mt-4 w-full" onClick={startNew} disabled={busy !== null}>
            {busy === "new" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <PlayCircle className="h-4 w-4" />
            )}
            {busy === "new" ? "Starting…" : "Start a new meeting"}
          </Button>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button asChild variant="secondary">
            <Link to="/recaps">
              <FileText className="h-3.5 w-3.5" /> View recap
            </Link>
          </Button>
          <Button asChild variant="ghost">
            <Link to="/">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to meetings
            </Link>
          </Button>
        </div>
        <button
          onClick={reopen}
          disabled={busy !== null}
          className="mt-6 inline-flex items-center gap-1.5 text-xs text-muted-foreground underline hover:text-foreground"
        >
          {busy === "reopen" && <Loader2 className="h-3 w-3 animate-spin" />}
          Reopen this meeting (keep ratings)
        </button>
      </div>
    </div>
  );
}
