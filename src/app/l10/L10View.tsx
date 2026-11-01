"use client";

import { useEffect, useState } from "react";
import { Button, Card, CardTitle, Field, Modal, StatusToggle, cx, inputClass, tableHeadClass } from "@/components/ui";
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
const scoreCols = (n: number) => ({ gridTemplateColumns: `minmax(180px,2fr) minmax(90px,1fr) minmax(70px,1fr) repeat(${n},minmax(64px,1fr))` });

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
          <div className="text-[13px] font-semibold text-bronze">L10 MEETINGS</div>
          <h1 className="m-0 mt-0.5 text-[26px] font-bold">
            Leadership L10 · {dayName}, {shortDate}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {meeting && (
            <span
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-ink px-4 font-mono text-sm text-white"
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
                  <span className={cx("font-mono", !current && "text-muted")}>{item.minutes}m</span>
                </>
              );
              const rowClass = cx(
                "flex w-full justify-between border-t border-rule py-2.5 text-left text-sm",
                current && "font-bold text-bronze",
              );
              return (
                <li key={item.id} aria-current={current && meeting ? "step" : undefined}>
                  {meeting ? (
                    <button
                      type="button"
                      className={cx(rowClass, "hover:text-bronze")}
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
                <label key={todo.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 border-t border-rule text-sm">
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
              {todos.length === 0 && <p className="m-0 border-t border-rule py-3 text-sm text-muted">No open to-dos.</p>}
            </Card>
          </div>
          <IssuesList onSolved={() => meeting && setMeeting({ ...meeting, issuesSolved: meeting.issuesSolved + 1 })} />
        </div>
      </div>

      <Modal open={showPast} title="Past meetings" onClose={() => setShowPast(false)}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className={tableHeadClass}>
                {["DATE", "LENGTH", "RATING", "ISSUES SOLVED", "TO-DOS DONE"].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-bold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pastMeetings.map((m) => (
                <tr key={m.id} className="border-t border-rule">
                  <td className="px-3 py-2.5 font-semibold">{formatLongDate(m.date)}</td>
                  <td className="px-3 py-2.5 font-mono">{m.durationMin}m</td>
                  <td className="px-3 py-2.5 font-mono">{m.rating}/10</td>
                  <td className="px-3 py-2.5 font-mono">{m.issuesSolved}</td>
                  <td className="px-3 py-2.5 font-mono">{m.todosCompleted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
    <Card aria-label="Scorecard" className="overflow-x-auto p-0">
      <div className="min-w-[900px]">
        <div className="flex items-baseline justify-between gap-3 px-5 py-4">
          <CardTitle>Scorecard</CardTitle>
          <span className="flex items-center gap-3 text-xs text-muted">
            Most recent week first. Click a value to update it.
            <Button variant="outline" onClick={addWeek}>
              Add week
            </Button>
          </span>
        </div>
        <div style={scoreCols(shownWeeks.length)} className={cx("grid gap-3", tableHeadClass, "px-5 py-2.5")}>
          <span>MEASURABLE</span>
          <span>OWNER</span>
          <span>GOAL</span>
          {shownWeeks.map((w) => (
            <span key={w.iso} title={`Week ending ${w.iso}`}>
              {weekLabel(w.iso)}
            </span>
          ))}
        </div>
        {measurables.map((m) => (
          <div key={m.id} style={scoreCols(shownWeeks.length)} className="grid items-center gap-3 border-t border-rule px-5 py-3 text-sm">
            <span className="font-semibold">{m.name}</span>
            <span title={m.owner}>{shortName(m.owner)}</span>
            <span className="font-mono whitespace-nowrap">{formatGoal(m)}</span>
            {shownWeeks.map((w) => {
              const v = m.weeks[w.index] ?? null;
              const label = weekLabel(w.iso);
              const onTrack = v === null ? null : measurableOnTrack(m, v);
              if (editing?.id === m.id && editing.week === w.index) {
                return (
                  <input
                    key={w.iso}
                    autoFocus
                    aria-label={`${m.name} week ${label}`}
                    defaultValue={v === null ? "" : String(v)}
                    className="w-full min-w-0 rounded-md border border-bronze px-2 py-1 font-mono text-sm"
                    onBlur={(e) => save(m, w.index, e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") save(m, w.index, e.currentTarget.value);
                      if (e.key === "Escape") setEditing(null);
                    }}
                  />
                );
              }
              return (
                <button
                  key={w.iso}
                  type="button"
                  onClick={() => setEditing({ id: m.id, week: w.index })}
                  aria-label={`${m.name} week ${label}: ${formatMeasurable(m.unit, v)}${onTrack === null ? ", empty" : onTrack ? ", on track" : ", off track"}`}
                  data-on-track={onTrack === null ? undefined : onTrack}
                  className={cx(
                    "justify-self-start rounded-md px-2 py-1 font-mono hover:ring-2 hover:ring-gold/60",
                    onTrack === null ? "text-muted" : onTrack ? "bg-ok" : "bg-bad",
                  )}
                >
                  {formatMeasurable(m.unit, v)}
                </button>
              );
            })}
          </div>
        ))}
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
        <div key={rock.id} className="flex items-center justify-between gap-3 border-t border-rule py-2.5 text-sm">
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
    <Card aria-label="Issues" className="flex flex-col gap-1">
      <div className="mb-2 flex items-center justify-between">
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
          className="flex items-center gap-3.5 border-t border-rule py-3 text-left text-sm hover:bg-cream/60"
        >
          <span className="rounded-md bg-ink px-2 py-0.5 font-mono text-white">{i + 1}</span>
          <span className="flex-1 font-semibold">{issue.title}</span>
          <span className="text-muted">{issue.owner}</span>
        </button>
      ))}
      {issues.length === 0 && <p className="m-0 border-t border-rule py-3 text-sm text-muted">No open issues. Nice work.</p>}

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
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What's the issue?" />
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

