"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, Card, cx } from "@/components/ui";
import { agendaFor, MEMBERS, SECTION_HINTS, type AgendaKey, type MeetingKey } from "@/lib/meetings/config";
import { displayName, effectiveAttendees, newItemId } from "@/lib/meetings/doc";
import { elapsedSeconds, emptyTimer, endedTimer, formatClock, pausedTimer, plannedSeconds, isReferenceView, readTimer, resumedTimer, startMeeting, type View } from "@/lib/meetings/timer";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import { AccountabilityChart } from "./_components/AccountabilityChart";
import { BusinessBest } from "./_components/BusinessBest";
import { Conclude, type EndFn } from "./_components/Conclude";
import { Headlines } from "./_components/Headlines";
import { Ids } from "./_components/Ids";
import { PrintButton } from "./_components/PrintButton";
import { ParkIt } from "./_components/ParkIt";
import { BusinessPlan } from "./_components/BusinessPlan";
import { Rocks } from "./_components/Rocks";
import { Scorecard } from "./_components/Scorecard";
import { Todos } from "./_components/Todos";
import { useMeetingSync, type LoadFn, type SaveFn, type SyncStatus } from "./useMeetingSync";

function statusText(s: SyncStatus): string {
  switch (s.kind) {
    case "empty":
      return "Nothing saved yet. Changes save as you go.";
    case "saved":
      return "All changes saved";
    case "saving":
      return "Saving…";
    case "failed":
      return `Not saved: ${s.message}`;
    case "conflict":
      return "Someone else changed this: choose below";
  }
}

const SHORTCUTS = "N or → next · P or ← back · Space start or pause · T new to-do · I add to IDS · ? this help";

export function MeetingView({
  info,
  initial,
  save,
  end,
  load,
  viewer,
  serverTime,
  today,
  debounceMs,
  pollMs,
}: {
  info: MeetingInfo;
  initial: LoadedMeeting;
  save: SaveFn;
  end: EndFn;
  load?: LoadFn;
  viewer: { id: string; label: string };
  /** The server's time when the page was rendered, to correct for a wrong laptop clock. */
  serverTime?: number;
  today: string;
  debounceMs?: number;
  pollMs?: number;
}) {
  const key = info.key as MeetingKey;
  const agenda = agendaFor(key);
  const [view, setViewLocal] = useState<View>(agenda[0].key);
  const { doc, edit, status, conflict, resolveConflict, retry, flushNow, serverNow } = useMeetingSync({ meetingKey: info.key, initial, save, load, serverTime, debounceMs, pollMs });

  const [sectionElapsed, setSectionElapsed] = useState<Partial<Record<AgendaKey, number>>>({});
  const [extras, setExtras] = useState<Partial<Record<AgendaKey, number>>>({});
  const advanced = useRef<Partial<Record<AgendaKey, boolean>>>({});
  const [notice, setNotice] = useState("");
  const people = (MEMBERS[key] ?? []).map(displayName);
  const attendees = effectiveAttendees(key, doc.attendees);

  /* ── The shared clock ─────────────────────────────────────────────── */
  const timer = readTimer(doc);
  const isLeader = !!timer.leader && timer.leader === viewer.id;
  const live = timer.started && !timer.ended;
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    if (!timer.running) return;
    const id = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(id);
  }, [timer.running, timer.startedAt, serverNow]);
  const elapsed = elapsedSeconds(timer, now);

  const setTimer = (fn: (t: ReturnType<typeof readTimer>) => ReturnType<typeof readTimer>) => edit((d) => ({ ...d, timer: fn(readTimer(d)) }));

  // When the leader changes section, every screen follows (the leader's view is part of the shared document).
  const selectView = (v: View) => {
    setViewLocal(v);
    if (live && isLeader) setTimer((t) => ({ ...t, leaderView: v }));
  };
  // Other screens follow the leader whenever the leader's section changes (adjusted while rendering, not in an effect).
  const [followed, setFollowed] = useState<View | null>(null);
  if (!isLeader && live && timer.leaderView && followed !== timer.leaderView) {
    setFollowed(timer.leaderView);
    if (isReferenceView(timer.leaderView) || agenda.some((a) => a.key === timer.leaderView)) setViewLocal(timer.leaderView);
  }

  const index = agenda.findIndex((a) => a.key === view);
  const section = agenda.find((a) => a.key === view);
  const go = (i: number) => selectView(agenda[Math.max(0, Math.min(agenda.length - 1, i))].key);

  const start = () => {
    edit((d) => startMeeting(d, serverNow(), viewer, attendees));
    setNow(serverNow());
    setViewLocal(agenda[0].key);
    elapsedBySection.current = {};
    advanced.current = {};
    setSectionElapsed({});
    setExtras({});
  };

  // Time in each section is this screen's own count, as in Lovable. The leader's screen moves on when a
  // section's planned time (plus any extra) runs out; that check lives in the clock's own tick.
  const latest = useRef({ isLeader, extras, section, index, agenda, go });
  useEffect(() => {
    latest.current = { isLeader, extras, section, index, agenda, go };
  });
  // The count itself lives in a ref (state is only for showing it), so the check below never reads a stale value.
  const elapsedBySection = useRef<Partial<Record<AgendaKey, number>>>({});
  useEffect(() => {
    if (!timer.running || isReferenceView(view)) return;
    const id = setInterval(() => {
      const L = latest.current;
      const elapsedHere = (elapsedBySection.current[view] ?? 0) + 1;
      elapsedBySection.current = { ...elapsedBySection.current, [view]: elapsedHere };
      setSectionElapsed(elapsedBySection.current);
      if (!L.isLeader || view === "conclude" || advanced.current[view]) return;
      const limit = plannedSeconds(L.section?.minutes ?? 0, L.extras[view] ?? 0);
      const next = L.agenda[L.index + 1];
      if (limit > 0 && elapsedHere >= limit && next) {
        advanced.current[view] = true;
        setNotice(`${L.section?.title} ran out of time. Moved to ${next.title}.`);
        L.go(L.index + 1);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [timer.running, view]);

  /* ── Keyboard shortcuts ───────────────────────────────────────────── */
  const [parkOpen, setParkOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const toggleClock = () => {
    if (!timer.started || timer.ended) start();
    else if (isLeader) setTimer((t) => (t.running ? pausedTimer(t, serverNow()) : resumedTimer(t, serverNow())));
  };
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyHandler.current = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "n" || e.key === "N" || e.key === "ArrowRight") {
        e.preventDefault();
        go(index + 1);
      } else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") {
        e.preventDefault();
        go(index - 1);
      } else if (e.key === " ") {
        e.preventDefault();
        toggleClock();
      } else if (e.key === "t" || e.key === "T") {
        const t = agenda.findIndex((a) => a.key === "todos");
        if (t < 0) return;
        e.preventDefault();
        go(t);
        setTimeout(() => document.querySelector<HTMLInputElement>('input[aria-label="New to-do"]')?.focus(), 60);
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        setParkOpen(true);
      } else if (e.key === "?") {
        e.preventDefault();
        setHelp((h) => !h);
      }
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const leaderName = isLeader ? "You're leading" : timer.leaderLabel ? `${timer.leaderLabel} is leading` : "";
  const planned = plannedSeconds(section?.minutes ?? 0, isReferenceView(view) ? 0 : (extras[view] ?? 0));
  const inSection = isReferenceView(view) ? 0 : (sectionElapsed[view] ?? 0);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/meetings" className="text-[13px] font-semibold text-bronze hover:underline print:hidden">
            ← All meetings
          </Link>
          <h1 className="m-0 mt-0.5 text-[26px] font-bold">{info.name}</h1>
          <p className="m-0 text-sm text-muted">
            {info.team} · {info.cadence}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <PrintButton />
          {live ? (
            <div className="flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 shadow-card">
              <span className="text-[11px] font-bold tracking-wider text-muted uppercase">Elapsed</span>
              <span data-testid="clock" className="font-mono text-xl font-bold tabular-nums">
                {formatClock(elapsed)}
              </span>
              {isLeader && (
                <>
                  <Button variant="outline" aria-label={timer.running ? "Pause the meeting clock" : "Resume the meeting clock"} onClick={toggleClock}>
                    {timer.running ? "Pause" : "Resume"}
                  </Button>
                  <Button variant="outline" aria-label="Reset the meeting clock" onClick={() => setTimer(() => emptyTimer())}>
                    Reset
                  </Button>
                </>
              )}
            </div>
          ) : (
            <Button variant="primary" onClick={start}>
              Start meeting
            </Button>
          )}
          {live && leaderName && <span className="rounded-full bg-cream px-3 py-1.5 text-xs font-semibold">{leaderName}</span>}
          <p role="status" aria-live="polite" data-testid="save-status" data-status={status.kind} className={cx("m-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold", status.kind === "failed" || status.kind === "conflict" ? "bg-warn text-warn-ink" : "bg-cream text-muted")}>
            {statusText(status)}
            {status.kind === "failed" && (
              <Button variant="link" className="ml-2" onClick={retry}>
                Try again
              </Button>
            )}
          </p>
        </div>
      </header>

      <p className="m-0 hidden text-sm print:block">{`${info.name} · ${view === "business-plan" ? "Business Plan" : view === "accountability" ? "Accountability Chart" : (section?.title ?? "")} · printed ${today}`}</p>

      {help && (
        <p role="note" className="m-0 rounded-lg bg-cream px-4 py-2 text-sm">
          {SHORTCUTS}
        </p>
      )}
      {notice && (
        <p role="status" className="m-0 rounded-lg bg-sunny px-4 py-2 text-sm">
          {notice}
        </p>
      )}

      {conflict && (
        <div role="alert" className="rounded-[10px] border border-warn bg-warn/30 p-4 text-sm">
          <b>Someone else changed this while you were editing.</b> Your other changes were kept. The page is paused until you choose. These places were changed by both of you:
          <ul className="my-2 list-disc pl-5">
            {conflict.places.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => resolveConflict("mine")}>
              Keep my version
            </Button>
            <Button onClick={() => resolveConflict("theirs")}>Use their version</Button>
          </div>
        </div>
      )}

      {timer.ended ? (
        <Card aria-label="Meeting over" className="flex flex-col gap-3">
          <h2 className="m-0 text-xl font-bold">This meeting was ended and its recap saved</h2>
          <p className="m-0 text-sm text-muted">Start a new meeting to begin with clean ratings and Business Best, or reopen this one to keep going.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={start}>
              Start a new meeting
            </Button>
            <Button onClick={() => setTimer(() => emptyTimer())}>Reopen this meeting</Button>
            <Link href="/meetings/recaps" className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-bronze hover:underline">
              See recaps
            </Link>
          </div>
        </Card>
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          <Card aria-label="Agenda" className="flex flex-[0_1_280px] flex-col gap-1 max-[700px]:flex-auto print:hidden">
            <h2 className="m-0 mb-2 text-base font-bold">Agenda · {agenda.reduce((s, a) => s + a.minutes, 0)} min</h2>
            <ol className="m-0 list-none p-0">
              {agenda.map((a, i) => (
                <li key={a.key}>
                  <button
                    type="button"
                    aria-current={a.key === view ? "step" : undefined}
                    onClick={() => selectView(a.key)}
                    className={cx("flex min-h-11 w-full items-center justify-between gap-2 border-t border-rule py-2 text-left text-sm hover:text-bronze", a.key === view && "font-bold text-bronze")}
                  >
                    <span>
                      {i + 1} · {a.title}
                    </span>
                    <span className="font-mono text-xs text-muted">{a.minutes + (extras[a.key] ?? 0)}m</span>
                  </button>
                </li>
              ))}
            </ol>
            <div className="mt-3 text-xs font-bold tracking-[0.06em] text-muted">REFERENCE</div>
            <button type="button" aria-current={view === "business-plan" ? "step" : undefined} onClick={() => selectView("business-plan")} className={cx("flex min-h-11 w-full items-center border-t border-rule py-2 text-left text-sm hover:text-bronze", view === "business-plan" && "font-bold text-bronze")}>
              Business Plan
            </button>
            <button type="button" aria-current={view === "accountability" ? "step" : undefined} onClick={() => selectView("accountability")} className={cx("flex min-h-11 w-full items-center border-t border-rule py-2 text-left text-sm hover:text-bronze", view === "accountability" && "font-bold text-bronze")}>
              Accountability Chart
            </button>
          </Card>

          <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4" inert={conflict ? true : undefined} aria-busy={conflict ? true : undefined}>
            <div>
              <h2 className="m-0 text-xl font-bold">{view === "business-plan" ? "Business Plan" : view === "accountability" ? "Accountability Chart" : section?.title}</h2>
              <p className="m-0 mt-0.5 text-sm text-muted">{view === "business-plan" ? "Vision, core values and the 1- and 3-year picture. Edits save for everyone." : view === "accountability" ? "One name per seat. Changes save for the whole team." : SECTION_HINTS[view]}</p>
              {live && !isReferenceView(view) && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
                  <span data-testid="section-clock" className={cx("font-mono", inSection > planned && "font-bold text-[#8a1c1c]")}>
                    {formatClock(inSection)} / {formatClock(planned)}
                  </span>
                  <span aria-hidden className="h-1.5 w-40 overflow-hidden rounded-full bg-cream">
                    <span className="block h-full bg-gold" style={{ width: `${planned ? Math.min(100, (inSection / planned) * 100) : 0}%` }} />
                  </span>
                  <Button
                    variant="outline"
                    aria-label="Add 5 minutes to this section"
                    onClick={() => {
                      setExtras((x) => ({ ...x, [view]: (x[view] ?? 0) + 5 }));
                      advanced.current[view] = false;
                    }}
                  >
                    +5m
                  </Button>
                </div>
              )}
            </div>

            {view === "business-best" && <BusinessBest attendees={attendees} onChange={(next) => edit((d) => ({ ...d, attendees: next }))} />}
            {view === "scorecard" && <Scorecard doc={doc} edit={edit} people={people} />}
            {view === "rocks" && <Rocks rocks={doc.rocks} onChange={(rocks) => edit((d) => ({ ...d, rocks }))} people={people} today={today} />}
            {view === "headlines" && <Headlines headlines={doc.headlines} onChange={(headlines) => edit((d) => ({ ...d, headlines }))} author={people[0] ?? ""} />}
            {view === "todos" && <Todos todos={doc.todos} onChange={(todos) => edit((d) => ({ ...d, todos }))} people={people} today={today} />}
            {view === "ids" && <Ids doc={doc} edit={edit} session={timer.sessionId ?? "pending"} meetingKey={info.key} />}
            {view === "conclude" && (
              <Conclude
                meetingKey={info.key}
                doc={doc}
                attendees={attendees}
                edit={edit}
                onRate={(id, rating) => edit((d) => ({ ...d, attendees: attendees.map((a) => (a.id === id ? { ...a, rating } : a)) }))}
                end={end}
                flushNow={flushNow}
                sessionKey={timer.sessionId ?? "pending"}
                fixedSessionId={timer.sessionId}
                durationSeconds={elapsed}
                onEnded={() => setTimer((t) => endedTimer(t, serverNow()))}
              />
            )}
            {view === "business-plan" && <BusinessPlan meetingName={info.name} doc={doc} edit={edit} />}
            {view === "accountability" && <AccountabilityChart seats={doc.seats} onChange={(seats) => edit((d) => ({ ...d, seats }))} />}

            {!isReferenceView(view) && (
              <div className="flex items-center justify-between gap-2 border-t border-rule pt-3 print:hidden">
                <Button disabled={index <= 0} onClick={() => go(index - 1)}>
                  ← {index > 0 ? agenda[index - 1].title.split("·").pop()?.trim() : "Back"}
                </Button>
                <Button variant="primary" disabled={index >= agenda.length - 1} onClick={() => go(index + 1)}>
                  {index < agenda.length - 1 ? agenda[index + 1].title.split("·").pop()?.trim() : "Done"} →
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Room at the bottom so the floating Add to IDS button never covers the last rows. */}
      <div aria-hidden className="h-20" />
      <ParkIt open={parkOpen} setOpen={setParkOpen} onPark={(title) => edit((d) => ({ ...d, issues: [...d.issues, { id: newItemId(), title, notes: "", resolved: false }] }))} />
    </>
  );
}
