"use client";

import Link from "next/link";
import { useState } from "react";
import { Card } from "@/components/ui";
import { WEEKDAY_NAMES, onSchedule, scheduleLabel, type MeetingDetails, type OccurrenceInput, type ScheduleInput, type ScheduleSaveResult } from "@/lib/calendar/schedules";

/**
 * One L10's details on the Calendar (docs/calendar-design.md §5d): its day, Central time and length, who leads and who
 * attends (names only, as the meeting page lists them), and a link to open the meeting. Its attendees and hub admins
 * change its time here, every week or only on the date it was opened from (the owner, 27 Nov 2026: "ability to edit
 * times pls and make it recurring or just for that specific time"); the database checks who on save and tells the other
 * attendees.
 */
export function MeetingPanel({
  meeting,
  canEdit,
  save,
  saveOccurrence,
  date = null,
  startEditing = false,
  onSaved,
  onClose,
}: {
  meeting: MeetingDetails;
  canEdit: boolean;
  save: (input: ScheduleInput) => Promise<ScheduleSaveResult>;
  saveOccurrence?: (input: OccurrenceInput) => Promise<ScheduleSaveResult>;
  /** The date this panel was opened from (a day's meeting), for "Only this date". */
  date?: string | null;
  startEditing?: boolean;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(canEdit && startEditing);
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
        <dd className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{meeting.startTime ? `${clockLabel(meeting.startTime)} Central` : "Time not set"}</span>
          {/* The owner, 27 Nov 2026, on a meeting panel: "need an edit here for the time not have to go inside the actual app
              pls so its easier and it just updates to alll" ("in the apps etc leadership etc"): the same edit on the Time row in
              all three apps. Saved here, so every app's calendar shows the new time and every attendee is told. */}
          {canEdit && !editing ? (
            <button type="button" className="rounded-md border border-ink/20 px-2 py-0.5 text-xs font-semibold" onClick={() => setEditing(true)}>
              {meeting.weekday === null ? "Add day and time" : "Edit time"}
            </button>
          ) : null}
        </dd>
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
      </div>
      {canEdit && editing ? (
        <ScheduleForm
          meeting={meeting}
          date={date}
          save={save}
          saveOccurrence={saveOccurrence}
          onDone={(saved) => {
            setEditing(false);
            if (saved) onSaved();
          }}
        />
      ) : null}
    </Card>
  );
}

/** "Mon, Nov 2" for a YYYY-MM-DD date. */
export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

function ScheduleForm({
  meeting,
  date,
  save,
  saveOccurrence,
  onDone,
}: {
  meeting: MeetingDetails;
  date: string | null;
  save: (input: ScheduleInput) => Promise<ScheduleSaveResult>;
  saveOccurrence?: (input: OccurrenceInput) => Promise<ScheduleSaveResult>;
  onDone: (saved: boolean) => void;
}) {
  // Both choices, always (the owner, 27 Nov 2026, on the SD L10s with no day set: "they should be able to edit and set
  // time when they click on that, either for a specific day or for all recurring"). Opened from a day: that date; from
  // the panel or the "No day set" list: pick one. Every 2 weeks, and moving one date to another (a district manager,
  // 1 Dec 2026: "I tried to get on Ask Sunny and change the time and date of my meetings to Bi-weekly ... I can't figure
  // out how to change the date and time"; 20261226120000).
  const canOneOff = Boolean(saveOccurrence);
  const [scope, setScope] = useState<"weekly" | "date" | "move">("weekly");
  const [weekday, setWeekday] = useState(meeting.weekday === null ? "" : String(meeting.weekday));
  const [everyWeeks, setEveryWeeks] = useState<1 | 2>(meeting.everyWeeks === 2 ? 2 : 1);
  const [firstDate, setFirstDate] = useState(meeting.firstDate ?? date ?? "");
  const [toDate, setToDate] = useState("");
  const [time, setTime] = useState(meeting.startTime ?? "");
  const [minutes, setMinutes] = useState(meeting.minutes ? String(meeting.minutes) : "");
  const [cancelled, setCancelled] = useState(false);
  const [onDate, setOnDate] = useState(date ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const oneOff = canOneOff && scope === "date";
  const moving = canOneOff && scope === "move";
  // Cancelling is for a date the meeting usually falls on (its weekday, and its week when every 2 weeks); any other date
  // is simply not added.
  const usualDate = Boolean(onDate && onSchedule(meeting, onDate));
  const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const length = minutes.trim() === "" ? null : Number(minutes);
    if (length !== null && (!Number.isInteger(length) || length < 5 || length > 480)) return setError("The length must be 5 to 480 minutes.");
    if ((oneOff || moving) && !isDate(onDate)) return setError(moving ? "Pick the date it was on." : "Pick the date.");
    if (oneOff && !cancelled && !time) return setError("Pick the start time for that date.");
    if (moving && !isDate(toDate)) return setError("Pick the new date.");
    if (moving && toDate === onDate) return setError("Pick a different date to move it to.");
    if (moving && !time) return setError("Pick the start time on the new date.");
    const biweekly = !oneOff && !moving && everyWeeks === 2;
    if (biweekly && weekday === "") return setError("Pick the day for every 2 weeks.");
    if (biweekly && !isDate(firstDate)) return setError("Pick the date of a meeting in the every-2-weeks pattern.");
    if (biweekly && new Date(`${firstDate}T12:00:00Z`).getUTCDay() !== Number(weekday)) return setError(`That date is not a ${WEEKDAY_NAMES[Number(weekday)]}.`);
    setBusy(true);
    setError(null);
    const off = cancelled && usualDate;
    let r: ScheduleSaveResult;
    if (moving) {
      // The new date first, so a failure never leaves the meeting on no date; then the old one cancelled (a regular date)
      // or cleared (a date it was moved to before).
      r = await saveOccurrence!({ key: meeting.key, date: toDate, time, minutes: length, cancelled: false });
      if (r.ok) {
        const removed = await saveOccurrence!({ key: meeting.key, date: onDate, time: null, minutes: null, cancelled: usualDate });
        if (!removed.ok) {
          setBusy(false);
          return setError(`It is now on ${shortDate(toDate)}, but ${shortDate(onDate)} could not be taken off. Open ${shortDate(onDate)} and cancel it there.`);
        }
      }
    } else if (oneOff) {
      r = await saveOccurrence!({ key: meeting.key, date: onDate, time: off ? null : time || null, minutes: off ? null : length, cancelled: off });
    } else {
      r = await save({
        key: meeting.key,
        weekday: weekday === "" ? null : Number(weekday),
        time: time || null,
        minutes: length,
        everyWeeks: biweekly ? 2 : 1,
        firstDate: biweekly ? firstDate : null,
      });
    }
    setBusy(false);
    if (!r.ok)
      return setError(
        r.reason === "forbidden" ? "Only this meeting's attendees and admins can change its time." : r.reason === "invalid" ? "Check the day, time and length." : "It couldn't be saved just now. Try again in a minute.",
      );
    onDone(true);
  };
  return (
    <form onSubmit={submit} aria-label={`Set ${meeting.name} day and time`} className="mt-3 grid gap-2 rounded-md border border-ink/10 p-3 text-sm sm:grid-cols-3">
      {canOneOff ? (
        <fieldset className="m-0 flex flex-wrap gap-x-4 gap-y-1 border-0 p-0 sm:col-span-3">
          <legend className="mb-1 text-xs text-muted">Change it</legend>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="scope" checked={scope === "weekly"} onChange={() => setScope("weekly")} />
            The regular schedule
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="scope" checked={scope === "date"} onChange={() => setScope("date")} />
            {date ? `Only this date (${shortDate(date)})` : "Only one date"}
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" name="scope" checked={scope === "move"} onChange={() => setScope("move")} />
            {date ? `Move ${shortDate(date)} to another date` : "Move one date to another date"}
          </label>
        </fieldset>
      ) : null}
      {moving ? (
        <>
          {date ? null : (
            <label className="grid gap-1">
              <span className="text-xs text-muted">It was on</span>
              <input type="date" value={onDate} onChange={(e) => setOnDate(e.target.value)} className="rounded border border-ink/20 px-2 py-1" aria-label="It was on" />
            </label>
          )}
          <label className="grid gap-1">
            <span className="text-xs text-muted">New date</span>
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded border border-ink/20 px-2 py-1" aria-label="New date" />
          </label>
        </>
      ) : oneOff ? (
        <>
          {date ? null : (
            <label className="grid gap-1">
              <span className="text-xs text-muted">Date</span>
              <input type="date" value={onDate} onChange={(e) => setOnDate(e.target.value)} className="rounded border border-ink/20 px-2 py-1" aria-label="Date" />
            </label>
          )}
          {usualDate ? (
            <label className="flex items-center gap-1.5 sm:col-span-3">
              <input type="checkbox" checked={cancelled} onChange={(e) => setCancelled(e.target.checked)} />
              Cancel the meeting on {shortDate(onDate)}
            </label>
          ) : null}
        </>
      ) : (
        <>
          <label className="grid gap-1">
            <span className="text-xs text-muted">Repeats</span>
            <select value={everyWeeks} onChange={(e) => setEveryWeeks(e.target.value === "2" ? 2 : 1)} className="rounded border border-ink/20 px-2 py-1" aria-label="Repeats">
              <option value={1}>Every week</option>
              <option value={2}>Every 2 weeks (bi-weekly)</option>
            </select>
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-muted">Day</span>
            <select value={weekday} onChange={(e) => setWeekday(e.target.value)} className="rounded border border-ink/20 px-2 py-1" aria-label="Day">
              <option value="">No day set</option>
              {WEEKDAY_NAMES.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          {everyWeeks === 2 ? (
            <label className="grid gap-1">
              <span className="text-xs text-muted">A date it is held on</span>
              <input type="date" value={firstDate} onChange={(e) => setFirstDate(e.target.value)} className="rounded border border-ink/20 px-2 py-1" aria-label="A date it is held on" />
            </label>
          ) : null}
        </>
      )}
      {oneOff && cancelled && usualDate ? null : (
        <>
          <label className="grid gap-1">
            <span className="text-xs text-muted">Start time (Central)</span>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="rounded border border-ink/20 px-2 py-1" aria-label="Start time (Central)" />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-muted">Length (minutes)</span>
            <input type="number" min={5} max={480} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} className="rounded border border-ink/20 px-2 py-1" />
          </label>
        </>
      )}
      {error ? (
        <p role="alert" className="m-0 text-sm text-red-700 sm:col-span-3">
          {error}
        </p>
      ) : null}
      <p className="m-0 text-xs text-muted sm:col-span-3">The meeting&apos;s other attendees are told about the change, in whichever app they use.</p>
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
