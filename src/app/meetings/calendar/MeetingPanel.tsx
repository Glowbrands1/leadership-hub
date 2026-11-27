"use client";

import Link from "next/link";
import { useState } from "react";
import { Card } from "@/components/ui";
import { WEEKDAY_NAMES, scheduleLabel, type MeetingDetails, type ScheduleInput, type ScheduleSaveResult } from "@/lib/calendar/schedules";

/**
 * One L10's details on the Calendar (docs/calendar-design.md §5d): its day, Central time and length, who leads and who
 * attends (names only, as the meeting page lists them), and a link to open the meeting. A hub admin can set the day,
 * time and length here; the database checks the role again on save. Everyone else reads it.
 */
export function MeetingPanel({
  meeting,
  canEdit,
  save,
  onSaved,
  onClose,
}: {
  meeting: MeetingDetails;
  canEdit: boolean;
  save: (input: ScheduleInput) => Promise<ScheduleSaveResult>;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <Card aria-label={`${meeting.name} details`}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-base font-bold">{meeting.name}</h2>
          {meeting.team ? <p className="m-0 text-xs text-muted">{meeting.team}</p> : null}
        </div>
        <button type="button" onClick={onClose} className="rounded px-2 py-1 text-sm" aria-label="Close meeting details">
          ✕
        </button>
      </div>
      <dl className="m-0 mt-3 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-muted">When</dt>
        <dd className="m-0">{scheduleLabel(meeting)}</dd>
        <dt className="text-muted">Time</dt>
        <dd className="m-0">{meeting.startTime ? `${clockLabel(meeting.startTime)} Central` : "Time not set"}</dd>
        <dt className="text-muted">Length</dt>
        <dd className="m-0">{meeting.minutes ? `${meeting.minutes} min` : "Not set"}</dd>
        <dt className="text-muted">Leads it</dt>
        <dd className="m-0">{meeting.leader ?? "Not listed"}</dd>
        <dt className="text-muted">Attendees</dt>
        <dd className="m-0">
          {meeting.attendees.length ? (
            <ul aria-label={`${meeting.name} attendees`} className="m-0 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0">
              {meeting.attendees.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          ) : (
            "None listed"
          )}
        </dd>
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <Link href={meeting.href} className="font-semibold underline">
          Open the L10
        </Link>
        {canEdit && !editing ? (
          <button type="button" className="rounded-md border border-ink/20 px-3 py-1" onClick={() => setEditing(true)}>
            {meeting.weekday === null || !meeting.startTime ? "Add day and time" : "Edit day and time"}
          </button>
        ) : null}
      </div>
      {canEdit && editing ? (
        <ScheduleForm
          meeting={meeting}
          save={save}
          onDone={(saved) => {
            setEditing(false);
            if (saved) onSaved();
          }}
        />
      ) : null}
    </Card>
  );
}

function ScheduleForm({ meeting, save, onDone }: { meeting: MeetingDetails; save: (input: ScheduleInput) => Promise<ScheduleSaveResult>; onDone: (saved: boolean) => void }) {
  const [weekday, setWeekday] = useState(meeting.weekday === null ? "" : String(meeting.weekday));
  const [time, setTime] = useState(meeting.startTime ?? "");
  const [minutes, setMinutes] = useState(meeting.minutes ? String(meeting.minutes) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const length = minutes.trim() === "" ? null : Number(minutes);
    if (length !== null && (!Number.isInteger(length) || length < 5 || length > 480)) return setError("The length must be 5 to 480 minutes.");
    setBusy(true);
    setError(null);
    const r = await save({ key: meeting.key, weekday: weekday === "" ? null : Number(weekday), time: time || null, minutes: length });
    setBusy(false);
    if (!r.ok) return setError(r.reason === "forbidden" ? "Only hub admins can change a meeting's schedule." : r.reason === "invalid" ? "Check the day, time and length." : "It couldn't be saved just now. Try again in a minute.");
    onDone(true);
  };
  return (
    <form onSubmit={submit} aria-label={`Set ${meeting.name} day and time`} className="mt-3 grid gap-2 rounded-md border border-ink/10 p-3 text-sm sm:grid-cols-3">
      <label className="grid gap-1">
        <span className="text-xs text-muted">Day</span>
        <select value={weekday} onChange={(e) => setWeekday(e.target.value)} className="rounded border border-ink/20 px-2 py-1">
          <option value="">No day set</option>
          {WEEKDAY_NAMES.map((d, i) => (
            <option key={d} value={i}>
              {d}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1">
        <span className="text-xs text-muted">Start time (Central)</span>
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="rounded border border-ink/20 px-2 py-1" />
      </label>
      <label className="grid gap-1">
        <span className="text-xs text-muted">Length (minutes)</span>
        <input type="number" min={5} max={480} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} className="rounded border border-ink/20 px-2 py-1" />
      </label>
      {error ? (
        <p role="alert" className="m-0 text-sm text-red-700 sm:col-span-3">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2 sm:col-span-3">
        <button type="submit" disabled={busy} className="rounded-md bg-ink px-3 py-1 font-semibold text-white disabled:opacity-60">
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => onDone(false)} className="rounded-md px-3 py-1">
          Cancel
        </button>
      </div>
    </form>
  );
}

function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
