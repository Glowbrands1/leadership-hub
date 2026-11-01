"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, cx } from "@/components/ui";
import { Conclude, type EndFn } from "./_components/Conclude";
import { agendaFor, MEMBERS, SECTION_HINTS, type AgendaKey, type MeetingKey } from "@/lib/meetings/config";
import { displayName, effectiveAttendees, newItemId } from "@/lib/meetings/doc";
import type { LoadedMeeting, MeetingInfo } from "@/lib/meetings/types";
import { BusinessBest } from "./_components/BusinessBest";
import { Headlines } from "./_components/Headlines";
import { Ids } from "./_components/Ids";
import { ParkIt } from "./_components/ParkIt";
import { PlanReference } from "./_components/PlanReference";
import { Rocks } from "./_components/Rocks";
import { Scorecard } from "./_components/Scorecard";
import { Todos } from "./_components/Todos";
import { useMeetingSync, type SaveFn, type SyncStatus } from "./useMeetingSync";

type View = AgendaKey | "business-plan";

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

export function MeetingView({ info, initial, save, end, today, debounceMs }: { info: MeetingInfo; initial: LoadedMeeting; save: SaveFn; end: EndFn; today: string; debounceMs?: number }) {
  const key = info.key as MeetingKey;
  const agenda = agendaFor(key);
  const [view, setView] = useState<View>(agenda[0].key);
  const { doc, edit, status, conflict, resolveConflict, retry, flushNow } = useMeetingSync({ meetingKey: info.key, initial, save, debounceMs });

  const people = (MEMBERS[key] ?? []).map(displayName);
  const attendees = effectiveAttendees(key, doc.attendees);
  const index = agenda.findIndex((a) => a.key === view);
  const section = agenda.find((a) => a.key === view);
  const go = (i: number) => setView(agenda[Math.max(0, Math.min(agenda.length - 1, i))].key);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/meetings" className="text-[13px] font-semibold text-bronze hover:underline">
            ← All meetings
          </Link>
          <h1 className="m-0 mt-0.5 text-[26px] font-bold">{info.name}</h1>
          <p className="m-0 text-sm text-muted">
            {info.team} · {info.cadence}
          </p>
        </div>
        <p role="status" aria-live="polite" data-testid="save-status" data-status={status.kind} className={cx("m-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold", status.kind === "failed" || status.kind === "conflict" ? "bg-warn text-warn-ink" : "bg-cream text-muted")}>
          {statusText(status)}
          {status.kind === "failed" && (
            <Button variant="link" className="ml-2" onClick={retry}>
              Try again
            </Button>
          )}
        </p>
      </header>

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

      <div className="flex flex-wrap items-start gap-4">
        <Card aria-label="Agenda" className="flex flex-[0_1_280px] flex-col gap-1 max-[700px]:flex-auto">
          <h2 className="m-0 mb-2 text-base font-bold">Agenda · {agenda.reduce((s, a) => s + a.minutes, 0)} min</h2>
          <ol className="m-0 list-none p-0">
            {agenda.map((a, i) => (
              <li key={a.key}>
                <button
                  type="button"
                  aria-current={a.key === view ? "step" : undefined}
                  onClick={() => setView(a.key)}
                  className={cx("flex min-h-11 w-full items-center justify-between gap-2 border-t border-rule py-2 text-left text-sm hover:text-bronze", a.key === view && "font-bold text-bronze")}
                >
                  <span>
                    {i + 1} · {a.title}
                  </span>
                  <span className="font-mono text-xs text-muted">{a.minutes}m</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-3 text-xs font-bold tracking-[0.06em] text-muted">REFERENCE</div>
          <button type="button" aria-current={view === "business-plan" ? "step" : undefined} onClick={() => setView("business-plan")} className={cx("flex min-h-11 w-full items-center border-t border-rule py-2 text-left text-sm hover:text-bronze", view === "business-plan" && "font-bold text-bronze")}>
            Business Plan
          </button>
        </Card>

        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4" inert={conflict ? true : undefined} aria-busy={conflict ? true : undefined}>
          <div>
            <h2 className="m-0 text-xl font-bold">{view === "business-plan" ? "Business Plan" : section?.title}</h2>
            <p className="m-0 mt-0.5 text-sm text-muted">{view === "business-plan" ? "Vision, core values and the 1- and 3-year picture for this meeting." : SECTION_HINTS[view]}</p>
          </div>

          {view === "business-best" && <BusinessBest attendees={attendees} onChange={(next) => edit((d) => ({ ...d, attendees: next }))} />}
          {view === "scorecard" && <Scorecard doc={doc} edit={edit} people={people} />}
          {view === "rocks" && <Rocks rocks={doc.rocks} onChange={(rocks) => edit((d) => ({ ...d, rocks }))} people={people} today={today} />}
          {view === "headlines" && <Headlines headlines={doc.headlines} onChange={(headlines) => edit((d) => ({ ...d, headlines }))} author={people[0] ?? ""} />}
          {view === "todos" && <Todos todos={doc.todos} onChange={(todos) => edit((d) => ({ ...d, todos }))} people={people} today={today} />}
          {view === "ids" && <Ids doc={doc} edit={edit} session="pending" />}
          {view === "conclude" && (
            <Conclude
              meetingKey={info.key}
              doc={doc}
              attendees={attendees}
              edit={edit}
              onRate={(id, rating) => edit((d) => ({ ...d, attendees: attendees.map((a) => (a.id === id ? { ...a, rating } : a)) }))}
              end={end}
              flushNow={flushNow}
              sessionKey="pending"
              durationSeconds={0}
            />
          )}
          {view === "business-plan" && <PlanReference vto={doc.vto} />}

          {view !== "business-plan" && (
            <div className="flex items-center justify-between gap-2 border-t border-rule pt-3">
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

      {/* Room at the bottom so the floating Add to IDS button never covers the last rows. */}
      <div aria-hidden className="h-20" />
      <ParkIt onPark={(title) => edit((d) => ({ ...d, issues: [...d.issues, { id: newItemId(), title, notes: "", resolved: false }] }))} />
    </>
  );
}
