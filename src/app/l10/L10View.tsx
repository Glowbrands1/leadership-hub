"use client";

import { useEffect, useState } from "react";
import { Button, Card, CardTitle, EmptyState, Eyebrow, Field, Modal, StatusToggle, cx, inputClass, numClass, tableClass, tableHeadClass } from "@/components/ui";
import { addDays, formatLongDate, parseIsoDate } from "@/lib/format";
import { AGENDA, AGENDA_TOTAL_MIN } from "@/lib/data/l10";
import { LOCATIONS, getLocation } from "@/lib/data/locations";
import { useIssues, useMeasurables, usePastMeetings, useRocks, useScorecardWeeks, useTodos } from "@/lib/hub-state";
import { LEADERSHIP_TEAM } from "@/lib/people";
import { measurableOnTrack, nextMeetingDate } from "@/lib/status";
import { newId } from "@/lib/store";
import type { Issue, Measurable, RockStatus } from "@/lib/types";
import { formatGoal, formatMeasurable, parseMeasurableInput, shortName, weekLabel } from "./scorecard";

const ROCK_STATUSES: readonly RockStatus[] = ["On track", "At risk", "Off track", "Done"];
const SHOWN_WEEKS = 8;

function formatClock(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

interface MeetingState {
  startedAt: number;
  step: number;
  issuesSolved: number;
  todosDoneAtStart: number;
}

export function L10View() {
  const meetingDate = nextMeetingDate();
  const dayName = parseIsoDate(meetingDate).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const shortDate = parseIsoDate(meetingDate).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

  const [meeting, setMeeting] = useState<MeetingState | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [showPast, setShowPast] = useState(false);
  const [concluding, setConcluding] = useState(false);

  const [todos, setTodos] = useTodos();
  const [pastMeetings, setPastMeetings] = usePastMeetings();

  useEffect(() => {
    if (!meeting) return;
    const tick = () => setElapsed(Math.floor((Date.now() - meeting.startedAt) / 1000));
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [meeting]);

  function startMeeting() {
    setElapsed(0);
    setMeeting({ startedAt: Date.now(), step: 0, issuesSolved: 0, todosDoneAtStart: todos.filter((t) => t.done).length });
  }

  function concludeMeeting(rating: number) {
    if (!meeting) return;
    setPastMeetings((prev) => [
      {
        id: newId("pm"),
        date: meetingDate,
        rating,
        issuesSolved: meeting.issuesSolved,
        todosCompleted: Math.max(0, todos.filter((t) => t.done).length - meeting.todosDoneAtStart),
        durationMin: Math.max(1, Math.round(elapsed / 60)),
      },
      ...prev,
    ]);
    setMeeting(null);
    setConcluding(false);
  }

  const activeStep = meeting ? meeting.step : AGENDA.findIndex((a) => a.id === "ids");

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Eyebrow>L10 MEETINGS</Eyebrow>
          <h1 className="m-0 mt-1 text-[22px] leading-tight sm:text-[28px] font-bold tracking-tight">
            Leadership L10 · {dayName}, {shortDate}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {meeting && (
            <span
              className="glass-tile inline-flex min-h-11 items-center gap-2 px-4 font-mono text-sm tabular-nums"
              aria-live="off"
              data-testid="meeting-timer"
            >
              <span className="size-2 animate-pulse rounded-full bg-gold" aria-hidden />
              {formatClock(elapsed)}
            </span>
          )}
          <Button onClick={() => setShowPast(true)}>Past meetings</Button>
          {meeting ? (
            <Button variant="primary" onClick={() => setConcluding(true)}>
              End meeting
            </Button>
          ) : (
            <Button variant="primary" onClick={startMeeting}>
              Start meeting
            </Button>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-4">
        <Card aria-label="Agenda" className="flex flex-[0_1_280px] flex-col gap-1 max-[700px]:flex-auto">
          <CardTitle className="mb-2">Agenda · {AGENDA_TOTAL_MIN} min</CardTitle>
          <ol className="m-0 list-none p-0">
            {AGENDA.map((item, i) => {
              const current = i === activeStep;
              const content = (
                <>
                  <span>
                    {i + 1} · {item.label}
                  </span>
                  <span className={cx("font-mono tabular-nums", !current && "text-muted")}>{item.minutes}m</span>
                </>
              );
              const rowClass = cx(
                "flex min-h-11 w-full items-center justify-between border-t border-line/50 py-2 text-left text-sm",
                current && "font-bold text-bronze-deep",
              );
              return (
                <li key={item.id} aria-current={current && meeting ? "step" : undefined}>
                  {meeting ? (
                    <button
                      type="button"
                      className={cx(rowClass, "hover:text-bronze-deep")}
                      onClick={() => setMeeting({ ...meeting, step: i })}
                    >
                      {content}
                    </button>
                  ) : (
                    <div className={rowClass}>{content}</div>
                  )}
                </li>
              );
            })}
          </ol>
          {meeting && meeting.step < AGENDA.length - 1 && (
            <Button variant="outline" className="mt-2" onClick={() => setMeeting({ ...meeting, step: meeting.step + 1 })}>
              Next: {AGENDA[meeting.step + 1].label}
            </Button>
          )}
        </Card>

        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4">
          <Scorecard />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-4">
            <Rocks />
            <Card aria-label="To-dos" className="flex flex-col gap-1">
              <CardTitle className="mb-2">To-do list</CardTitle>
              {todos.map((todo) => (
                <label key={todo.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 border-t border-line/50 text-sm">
                  <input
                    type="checkbox"
                    className="size-[18px] accent-bronze"
                    checked={todo.done}
                    onChange={() => setTodos((prev) => prev.map((t) => (t.id === todo.id ? { ...t, done: !t.done } : t)))}
                  />
                  <span className={cx(todo.done && "text-muted line-through")}>
                    {todo.title} · {todo.owner}
                  </span>
                </label>
              ))}
              {todos.length === 0 && <EmptyState>No open to-dos.</EmptyState>}
            </Card>
          </div>
          <IssuesList onSolved={() => meeting && setMeeting({ ...meeting, issuesSolved: meeting.issuesSolved + 1 })} />
        </div>
      </div>

      <Modal open={showPast} title="Past meetings" onClose={() => setShowPast(false)}>
        <div className="glass-tile overflow-x-auto p-0">
          <table className={tableClass}>
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col">DATE</th>
                {["LENGTH", "RATING", "ISSUES SOLVED", "TO-DOS DONE"].map((h) => (
                  <th key={h} scope="col" className={numClass}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pastMeetings.map((m) => (
                <tr key={m.id}>
                  <th scope="row" className="whitespace-nowrap">
                    {formatLongDate(m.date)}
                  </th>
                  <td className={numClass}>{m.durationMin}m</td>
                  <td className={numClass}>{m.rating}/10</td>
                  <td className={numClass}>{m.issuesSolved}</td>
                  <td className={numClass}>{m.todosCompleted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pastMeetings.length === 0 && <EmptyState>No past meetings yet.</EmptyState>}
        <p className="m-0 text-[13px] text-muted">
          Average rating{" "}
          <span className="font-mono">
            {(pastMeetings.reduce((s, m) => s + m.rating, 0) / Math.max(1, pastMeetings.length)).toFixed(1)}
          </span>
        </p>
      </Modal>

      <ConcludeModal open={concluding} onCancel={() => setConcluding(false)} onSave={concludeMeeting} />
    </>
  );
}

function ConcludeModal({ open, onCancel, onSave }: { open: boolean; onCancel: () => void; onSave: (rating: number) => void }) {
  const [rating, setRating] = useState(8);
  return (
    <Modal
      open={open}
      title="Conclude meeting"
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel}>Keep meeting</Button>
          <Button variant="primary" onClick={() => onSave(rating)}>
            Save and end
          </Button>
        </>
      }
    >
      <p className="m-0 text-sm text-muted">Recap to-dos, cascade messages, then rate the meeting 1–10.</p>
      <Field label="Meeting rating">
        <select className={inputClass} value={rating} onChange={(e) => setRating(Number(e.target.value))}>
          {Array.from({ length: 10 }, (_, i) => 10 - i).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </Field>
    </Modal>
  );
}

function Scorecard() {
  const [measurables, setMeasurables] = useMeasurables();
  const [weekEndings, setWeekEndings] = useScorecardWeeks();
  const [editing, setEditing] = useState<{ id: string; week: number } | null>(null);

  // Most recent week first, like the Lovable scorecard.
  const shownWeeks = weekEndings
    .map((iso, index) => ({ iso, index }))
    .slice(-SHOWN_WEEKS)
    .reverse();

  function save(m: Measurable, week: number, raw: string) {
    const value = parseMeasurableInput(m.unit, raw);
    if (value !== null || raw.trim() === "") {
      setMeasurables((prev) =>
        prev.map((x) => {
          if (x.id !== m.id) return x;
          const weeks = [...x.weeks];
          while (weeks.length < weekEndings.length) weeks.push(null);
          weeks[week] = value;
          return { ...x, weeks };
        }),
      );
    }
    setEditing(null);
  }

  function addWeek() {
    const last = weekEndings[weekEndings.length - 1];
    setWeekEndings((prev) => [...prev, addDays(last, 7)]);
    setMeasurables((prev) => prev.map((x) => ({ ...x, weeks: [...x.weeks, null] })));
  }

  return (
    <Card aria-label="Scorecard" className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <CardTitle>Scorecard</CardTitle>
        <span className="flex flex-wrap items-center gap-3 text-xs text-muted">
          Most recent week first. Click a value to update it.
          <Button variant="outline" onClick={addWeek}>
            Add week
          </Button>
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className={cx(tableClass, "min-w-[900px] [&_:is(th,td)]:px-2.5 [&_td]:py-2")} aria-label="Scorecard measurables">
          <thead className={tableHeadClass}>
            <tr>
              <th scope="col">MEASURABLE</th>
              <th scope="col">OWNER</th>
              <th scope="col" className={numClass}>
                GOAL
              </th>
              {shownWeeks.map((w) => (
                <th key={w.iso} scope="col" title={`Week ending ${w.iso}`} className={numClass}>
                  {weekLabel(w.iso)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {measurables.map((m) => (
              <tr key={m.id}>
                <th scope="row">{m.name}</th>
                <td title={m.owner} className="whitespace-nowrap">
                  {shortName(m.owner)}
                </td>
                <td className={cx(numClass, "whitespace-nowrap")}>{formatGoal(m)}</td>
                {shownWeeks.map((w) => {
                  const v = m.weeks[w.index] ?? null;
                  const label = weekLabel(w.iso);
                  const onTrack = v === null ? null : measurableOnTrack(m, v);
                  if (editing?.id === m.id && editing.week === w.index) {
                    return (
                      <td key={w.iso} className={numClass}>
                        <input
                          autoFocus
                          name="measurable-value"
                          inputMode="decimal"
                          autoComplete="off"
                          aria-label={`${m.name} week ${label}`}
                          defaultValue={v === null ? "" : String(v)}
                          className="w-full min-w-0 rounded-lg border border-bronze bg-white px-2 py-1 text-right font-mono text-sm tabular-nums"
                          onBlur={(e) => save(m, w.index, e.currentTarget.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") save(m, w.index, e.currentTarget.value);
                            if (e.key === "Escape") setEditing(null);
                          }}
                        />
                      </td>
                    );
                  }
                  return (
                    <td key={w.iso} className={numClass}>
                      <button
                        type="button"
                        onClick={() => setEditing({ id: m.id, week: w.index })}
                        aria-label={`${m.name} week ${label}: ${formatMeasurable(m.unit, v)}${onTrack === null ? ", empty" : onTrack ? ", on track" : ", off track"}`}
                        data-on-track={onTrack === null ? undefined : onTrack}
                        className={cx(
                          "relative min-h-8 min-w-10 rounded-full px-2.5 py-1 font-mono tabular-nums after:absolute after:-inset-1.5 after:content-[''] hover:ring-2 hover:ring-gold/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze",
                          onTrack === null ? "text-muted ring-1 ring-line/60" : onTrack ? "bg-ok ring-1 ring-ink/10" : "bg-bad ring-1 ring-ink/10",
                        )}
                      >
                        {formatMeasurable(m.unit, v)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Rocks() {
  const [rocks, setRocks] = useRocks();
  return (
    <Card aria-label="Rocks" className="flex flex-col gap-1">
      <CardTitle className="mb-2">Rocks</CardTitle>
      {rocks.map((rock) => (
        <div key={rock.id} className="flex items-center justify-between gap-3 border-t border-line/50 py-2.5 text-sm">
          <span>
            {rock.title} <span className="text-muted">· {rock.owner}</span>
          </span>
          <StatusToggle
            label={rock.title}
            value={rock.status}
            options={ROCK_STATUSES}
            onChange={(status) => setRocks((prev) => prev.map((r) => (r.id === rock.id ? { ...r, status } : r)))}
          />
        </div>
      ))}
    </Card>
  );
}

function IssuesList({ onSolved }: { onSolved: () => void }) {
  const [issues, setIssues] = useIssues();
  const [, setTodos] = useTodos();
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Issue | null>(null);

  function solve(issue: Issue, makeTodo: boolean) {
    setIssues((prev) => prev.filter((i) => i.id !== issue.id));
    if (makeTodo) {
      setTodos((prev) => [
        ...prev,
        {
          id: newId("t"),
          title: issue.title,
          owner: issue.owner,
          due: addDays(nextMeetingDate(), 7),
          done: false,
          locationId: issue.locationId,
        },
      ]);
    }
    onSolved();
    setSelected(null);
  }

  return (
    <Card aria-label="Issues" className="flex flex-col gap-2">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <CardTitle>Issues list (IDS)</CardTitle>
        <Button variant="outline" onClick={() => setAdding(true)}>
          Add issue
        </Button>
      </div>
      {issues.map((issue, i) => (
        <button
          key={issue.id}
          type="button"
          onClick={() => setSelected(issue)}
          className="glass-tile glass-hover flex min-h-11 items-center gap-3.5 px-3.5 py-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze"
        >
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-ink/90 font-mono text-xs text-gold-head">{i + 1}</span>
          <span className="flex-1 font-semibold">{issue.title}</span>
          <span className="text-muted">{issue.owner}</span>
        </button>
      ))}
      {issues.length === 0 && <EmptyState>No open issues. Nice work.</EmptyState>}

      <AddIssueModal
        open={adding}
        onClose={() => setAdding(false)}
        onAdd={(issue) => {
          setIssues((prev) => [...prev, issue]);
          setAdding(false);
        }}
      />

      <Modal
        open={selected !== null}
        title={selected?.title ?? ""}
        onClose={() => setSelected(null)}
        footer={
          selected && (
            <>
              <Button onClick={() => solve(selected, true)}>Solve + create to-do</Button>
              <Button variant="primary" onClick={() => solve(selected, false)}>
                Mark solved
              </Button>
            </>
          )
        }
      >
        {selected && (
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted">Owner</dt>
            <dd className="m-0">{selected.owner}</dd>
            <dt className="text-muted">Location</dt>
            <dd className="m-0">{getLocation(selected.locationId)?.name ?? "Company-wide"}</dd>
            <dt className="text-muted">Detail</dt>
            <dd className="m-0">{selected.detail || "—"}</dd>
          </dl>
        )}
      </Modal>
    </Card>
  );
}

function AddIssueModal({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (issue: Issue) => void }) {
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState(LEADERSHIP_TEAM[0]);
  const [locationId, setLocationId] = useState("");
  const [detail, setDetail] = useState("");

  function reset() {
    setTitle("");
    setLocationId("");
    setDetail("");
  }

  return (
    <Modal
      open={open}
      title="Add issue"
      onClose={() => {
        reset();
        onClose();
      }}
      footer={
        <>
          <Button
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!title.trim()}
            onClick={() => {
              onAdd({ id: newId("i"), title: title.trim(), owner, locationId: locationId || undefined, detail: detail.trim() || undefined });
              reset();
            }}
          >
            Add issue
          </Button>
        </>
      }
    >
      <Field label="Issue">
        <input
          name="issue"
          autoComplete="off"
          className={inputClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Lobby TV won’t turn on…"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Owner">
          <select className={inputClass} value={owner} onChange={(e) => setOwner(e.target.value)}>
            {LEADERSHIP_TEAM.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </Field>
        <Field label="Location">
          <select className={inputClass} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">Company-wide</option>
            {LOCATIONS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Detail (optional)">
        <textarea className={cx(inputClass, "min-h-20 py-2")} value={detail} onChange={(e) => setDetail(e.target.value)} />
      </Field>
    </Modal>
  );
}

