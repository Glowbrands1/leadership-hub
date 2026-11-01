import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { AppSidebar } from "@/components/app-sidebar";
import { MeetingHeader } from "@/components/l10/MeetingHeader";
import { SectionShell } from "@/components/l10/SectionShell";
import { BusinessBest } from "@/components/l10/BusinessBest";
import { Scorecard } from "@/components/l10/Scorecard";
import { RockReview } from "@/components/l10/RockReview";
import { Headlines } from "@/components/l10/Headlines";
import { Todos, type TodosHandle } from "@/components/l10/Todos";
import { Ids } from "@/components/l10/Ids";
import { Conclude } from "@/components/l10/Conclude";
import { BusinessPlan } from "@/components/l10/BusinessPlan";
import { SectionNav } from "@/components/l10/SectionNav";
import { ParkItButton, type ParkItHandle } from "@/components/l10/ParkItButton";
import { AGENDA, useL10Meeting, type AgendaKey } from "@/hooks/use-l10-meeting";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useAuth } from "@/hooks/use-auth";
import { AuthCard } from "@/components/AuthCard";
import { canAccess, FULL_NAMES, LEADERS, MEETINGS, PEOPLE, type MeetingKey, type Person } from "@/lib/access";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { resetMeetingSession } from "@/lib/meeting-sync";
import { ArrowLeft, Keyboard, Loader2, PlayCircle } from "lucide-react";


import { toast } from "sonner";

export const Route = createFileRoute("/meeting/$key")({
  head: ({ params }) => {
    const m = MEETINGS.find((x) => x.key === params.key);
    const title = m ? `${m.name} · L10 Hub` : "Meeting · L10 Hub";
    const desc = m?.description ?? "Run your L10 meeting with agenda, timers, scorecard, and rocks.";
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
      ],
    };
  },
  component: MeetingPage,
});

const SCORECARD_OWNERS = [
  "Curt Bowen",
  "Marissa Lempka",
  "Madeline Patterson",
  "DJ Wade",
  "Colene Schildt",
  "Sarah Cotton",
  "Rachael Dugan",
  "Amber Needham",
  "Crystal",
  "Cory Frasier",
  "Caden",
  "Jon",
];

const INTROS: Record<string, string> = {
  "business-best": "Kick off the meeting — check off each attendee as they share a personal or business best.",
  scorecard: "Any metric off track from goal for two weeks becomes an issue.",
  rocks: "Quarterly priorities — company rocks first, then individual rocks with milestones.",
  headlines: "Bite-sized customer and employee news. Anything meaty becomes an issue.",
  todos: "Last week's commitments. Anything not done rolls to an issue.",
  ids: "Identify, discuss, and solve — top-voted issues first.",
  conclude: "Recap new to-dos, agree on the cascading message, and rate the meeting.",
};

function playChime() {
  try {
    const Ctx = (window as unknown as { AudioContext: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = 660;
    g.gain.value = 0.0001;
    o.connect(g).connect(ctx.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
    o.stop(ctx.currentTime + 0.65);
  } catch { /* no-op */ }
}

function MeetingPage() {
  const { key } = Route.useParams();
  const navigate = useNavigate();
  const [user, setUser] = useCurrentUser();
  const { session, loading: authLoading } = useAuth();
  const m = useL10Meeting(key, user);
  const todosRef = useRef<TodosHandle>(null);
  const parkRef = useRef<ParkItHandle>(null);
  const lastAdvanceRef = useRef<number>(0);

  const meeting = MEETINGS.find((x) => x.key === key);
  const allowed = canAccess(user, key as MeetingKey);

  useEffect(() => {
    if (!user) navigate({ to: "/" });
  }, [user, navigate]);

  // Any attendee can end the meeting — when they do, everyone is routed out.
  // But if the meeting is ALREADY over when this page opens, don't bounce the
  // person straight back out: show them a way to start a new one right here.
  const [wasOverOnOpen, setWasOverOnOpen] = useState<boolean | null>(null);
  const [restarting, setRestarting] = useState(false);
  useEffect(() => {
    if (!m.synced) return;
    setWasOverOnOpen((prev) => (prev === null ? m.ended : prev));
  }, [m.synced, m.ended]);
  useEffect(() => {
    if (wasOverOnOpen === null || wasOverOnOpen) return;
    if (m.ended) navigate({ to: "/meeting-over/$key", params: { key } });
  }, [m.ended, wasOverOnOpen, key, navigate]);

  const restart = async () => {
    if (restarting) return;
    setRestarting(true);
    try {
      await resetMeetingSession(key, true);
      window.location.reload();
    } catch (e) {
      toast.error("Couldn't start the meeting", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
      setRestarting(false);
    }
  };


  // Auto-advance toast + chime
  useEffect(() => {
    if (!m.advanceNotice) return;
    if (m.advanceNotice.at === lastAdvanceRef.current) return;
    lastAdvanceRef.current = m.advanceNotice.at;
    const fromTitle = AGENDA.find((a) => a.key === m.advanceNotice!.from)?.title ?? "";
    const toTitle = AGENDA.find((a) => a.key === m.advanceNotice!.to)?.title ?? "";
    playChime();
    toast(`Time's up — ${fromTitle}`, {
      description: `Moved to ${toTitle}.`,
      action: {
        label: "+5 min",
        onClick: () => {
          m.extendSection(m.advanceNotice!.from, 5);
          m.setView(m.advanceNotice!.from);
        },
      },
    });
  }, [m]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const editable = tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable;
      if (editable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n" || e.key === "N" || e.key === "ArrowRight") { e.preventDefault(); m.nextSection(); }
      else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") { e.preventDefault(); m.prevSection(); }
      else if (e.key === " ") { e.preventDefault(); if (!m.started) m.startMeeting(); else m.setRunning(!m.running); }
      else if (e.key === "t" || e.key === "T") { e.preventDefault(); m.setView("todos"); setTimeout(() => todosRef.current?.focusNew(), 60); }
      else if (e.key === "i" || e.key === "I") { e.preventDefault(); parkRef.current?.open(); }
      else if (e.key === "?") { e.preventDefault(); toast("Keyboard shortcuts", { description: "N/→ next · P/← prev · Space play/pause · T new to-do · I add to IDS" }); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [m]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (!session) return <AuthCard />;

  if (!meeting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="text-center">
          <h1 className="font-serif text-4xl">Meeting not found</h1>
          <Link to="/" className="mt-4 inline-block text-sm text-primary underline">
            Back to home
          </Link>
        </div>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-[var(--shadow-soft)]">
          <h1 className="font-serif text-3xl text-foreground">Access restricted</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {meeting.name} is limited to: {meeting.members.join(", ")}.
          </p>
          <Button className="mt-6" onClick={() => navigate({ to: "/" })}>
            <ArrowLeft className="h-3.5 w-3.5" /> Back to meetings
          </Button>
        </div>
      </div>
    );
  }

  if (wasOverOnOpen && m.ended) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-[var(--shadow-soft)]">
          <h1 className="font-serif text-3xl text-foreground">The last meeting is closed</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {meeting.name} was ended and its recap saved. Start a new one to begin with a clean
            slate — ratings and Business Best check-offs reset.
          </p>
          <Button className="mt-6 w-full" onClick={() => void restart()} disabled={restarting}>
            {restarting ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
            {restarting ? "Starting…" : "Start a new meeting"}
          </Button>
          <Button className="mt-3" variant="ghost" onClick={() => navigate({ to: "/" })}>
            <ArrowLeft className="h-3.5 w-3.5" /> Back to meetings
          </Button>
        </div>
      </div>
    );
  }


  const canSeeBusinessPlan = user === "Curt" || user === "Marissa" || user === "Maddie";
  const activeKey = m.view === "business-plan" ? null : (m.view as AgendaKey);

  return (
    <SidebarProvider>
      <AppSidebar
        active={m.view}
        onSelect={m.setView}
        sectionElapsed={m.sectionElapsed}
        meetingName={meeting.name}
        showBusinessPlan={canSeeBusinessPlan}
        currentUser={user}
        onSwitchUser={() => { setUser(null); navigate({ to: "/" }); }}
        plannedMinutes={m.plannedMinutes}
        agenda={m.agenda}
      />
      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-16 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur">
          <SidebarTrigger />
          <Separator orientation="vertical" className="h-6" />
          <Button variant="ghost" size="sm" asChild className="shrink-0">
            <Link to="/">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Back to meetings</span>
            </Link>
          </Button>
          <div className="flex-1" />


          <div className="ml-auto flex items-center gap-2">
            {m.leader && (
              <span className="hidden rounded-full border border-border bg-secondary px-2 py-1 text-[11px] text-muted-foreground md:inline">
                {m.isLeader ? "You're leading" : `${FULL_NAMES[m.leader as Person] ?? m.leader} is leading`}
              </span>
            )}
            <span className="hidden text-[11px] text-muted-foreground sm:inline">
              {m.saving ? "Saving…" : m.synced ? "Saved to cloud" : "Loading…"}
            </span>
            <Button
              variant="ghost"
              size="icon"
              title="Keyboard shortcuts (?)"
              onClick={() => toast("Keyboard shortcuts", { description: "N/→ next · P/← prev · Space play/pause · T new to-do · I add to IDS" })}
            >
              <Keyboard className="h-4 w-4" />
            </Button>
            <MeetingHeader
              elapsed={m.elapsed}
              running={m.running}
              started={m.started}
              onStart={m.startMeeting}
              onToggle={() => m.setRunning(!m.running)}
              onReset={m.reset}
              name={meeting.name}
              leaderName={FULL_NAMES[LEADERS[key as MeetingKey]] ?? LEADERS[key as MeetingKey]}
              canControl
            />


          </div>
        </header>
        <main className="flex-1 px-6 py-6">
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
            {activeKey && (
              <SectionNav
                activeKey={activeKey}
                onPrev={m.prevSection}
                onNext={m.nextSection}
                onExtend={(mins) => m.extendSection(activeKey, mins)}
                elapsedSec={m.sectionElapsed[activeKey]}
                plannedMin={m.plannedMinutes(activeKey)}
                agenda={m.agenda}
              />
            )}
            {m.view === "business-plan" ? (
              <BusinessPlan meetingName={meeting.name} rocks={m.rocks} seats={m.seats} setSeats={m.setSeats} vto={m.vto} setVto={m.setVto} />
            ) : (
              m.activeSection && (
                <SectionShell
                  title={m.activeSection.title}
                  planned={m.plannedMinutes(m.activeSection.key)}
                  elapsed={m.sectionElapsed[m.activeSection.key]}
                  intro={INTROS[m.activeSection.key]}
                >
                  {m.view === "business-best" && (
                    <BusinessBest attendees={m.attendees} setAttendees={m.setAttendees} />
                  )}
                  {m.view === "scorecard" && (
                    <Scorecard
                      rows={m.scorecard}
                      weekCount={m.weekCount}
                      weekEndings={m.weekEndings}
                      onAddWeek={m.addScorecardWeek}
                      onUpdateCell={m.updateScorecardCell}
                      people={SCORECARD_OWNERS}
                      onAddMetric={(nm) =>
                        m.setScorecard((rows) => [
                          ...rows,
                          {
                            id: Math.random().toString(36).slice(2, 10),
                            metric: nm.metric,
                            owner: nm.owner,
                            goal: nm.goal,
                            goalValue: nm.goalValue,
                            format: nm.format,
                            higherIsBetter: nm.higherIsBetter,
                            weeks: Array.from({ length: m.weekCount }, () => null),
                          },
                        ])
                      }
                      onRemoveMetric={(id) => m.setScorecard((rows) => rows.filter((r) => r.id !== id))}
                    />
                  )}
                  {m.view === "rocks" && (
                    <RockReview
                      rocks={m.rocks}
                      setRocks={m.setRocks}
                      attendees={meeting.members.map((p) => FULL_NAMES[p as Person] ?? p)}
                    />
                  )}
                  {m.view === "headlines" && (
                    <Headlines headlines={m.headlines} setHeadlines={m.setHeadlines} />
                  )}
                  {m.view === "todos" && (
                    <Todos ref={todosRef} todos={m.todos} setTodos={m.setTodos} people={[...PEOPLE]} />
                  )}
                  {m.view === "ids" && (
                    <Ids
                      issues={m.issues}
                      setIssues={m.setIssues}
                      setTodos={m.setTodos}
                      setRocks={m.setRocks}
                      setHeadlines={m.setHeadlines}
                      currentUser={user}
                      meetingKey={key}
                    />

                  )}

                  {m.view === "conclude" && (
                    <Conclude
                      attendees={m.attendees}
                      setAttendees={m.setAttendees}
                      todos={m.todos}
                      cascade={m.cascade}
                      setCascade={m.setCascade}
                      onEndMeeting={() => m.endMeeting(user ?? undefined)}
                      recaps={m.recaps}
                    />
                  )}
                </SectionShell>
              )
            )}
          </div>
        </main>
        <ParkItButton ref={parkRef} onPark={(title) => m.parkIssue(title, user ?? undefined)} />
      </SidebarInset>
    </SidebarProvider>
  );
}
