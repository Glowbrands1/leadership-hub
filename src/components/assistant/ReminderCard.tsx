"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { saveReminderAction } from "@/app/meetings/calendar/actions";
import { SAVE_FAIL, VISIBILITY_HINT } from "@/app/meetings/calendar/NewEvent";
import { REMINDER_TITLE_MAX, VISIBILITIES, VISIBILITY_LABEL, isReminderDraft, reminderRef, type ReminderDraft, type ReminderInput, type ReminderSaveResult, type Visibility } from "@/lib/calendar/reminders";

type Done = { state: "saved"; title: string; date: string; time: string | null; visibility: Visibility } | { state: "dismissed" };
const storeKey = (ref: string) => `lh-assistant:reminder:${ref}`;
function readDone(ref: string): Done | null {
  try {
    const raw = window.localStorage.getItem(storeKey(ref));
    return raw ? (JSON.parse(raw) as Done) : null;
  } catch {
    return null;
  }
}
function writeDone(ref: string, done: Done) {
  try {
    window.localStorage.setItem(storeKey(ref), JSON.stringify(done));
  } catch {
    /* storage off: the database still refuses a second copy of the same card */
  }
}

/** "Tue, Dec 1" from "2026-12-01"; "9:30 AM" from "09:30". */
export function whenLabel(date: string, time: string | null): string {
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${date}T12:00:00Z`));
  if (!time) return `${day}, all day`;
  const [h, m] = time.split(":").map(Number);
  return `${day}, ${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"} CT`;
}

interface ToolPartLike {
  toolCallId?: string;
  result?: unknown;
}

/**
 * The reminder the assistant drafted ("add a reminder to my calendar for January 20 titled Order lamps"), as a card the
 * person checks and saves. Nothing is saved until Save is pressed; then it is saved as the signed-in person, once per
 * card (the database ignores a second Save of the same card). After saving, the card says what was added, when and who
 * can see it.
 */
export function ReminderCard({ part, save = saveReminderAction }: { part: ToolPartLike; save?: (input: ReminderInput) => Promise<ReminderSaveResult> }) {
  const draft = isReminderDraft(part.result) ? part.result : null;
  if (!draft) return null;
  return <Body draft={draft} refId={reminderRef(part.toolCallId ?? "")} save={save} />;
}

function Body({ draft, refId, save }: { draft: ReminderDraft; refId: string; save: (input: ReminderInput) => Promise<ReminderSaveResult> }) {
  const [title, setTitle] = useState(draft.title);
  const [date, setDate] = useState(draft.date);
  const [time, setTime] = useState(draft.time ?? "");
  const [visibility, setVisibility] = useState<Visibility>(draft.visibility);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  useEffect(() => {
    const saved = readDone(refId);
    if (saved) setDone(saved); // eslint-disable-line react-hooks/set-state-in-effect
  }, [refId]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await save({ title: title.trim(), date, time: time || null, visibility, ref: refId });
      if (!r.ok) return setError(SAVE_FAIL[r.reason]);
      const result: Done = { state: "saved", title: title.trim(), date, time: time || null, visibility };
      writeDone(refId, result);
      setDone(result);
    } catch {
      setError(SAVE_FAIL.unavailable);
    } finally {
      setBusy(false);
    }
  };
  const dismiss = () => {
    const result: Done = { state: "dismissed" };
    writeDone(refId, result);
    setDone(result);
  };

  if (done?.state === "dismissed") return <p className="my-2 text-xs font-semibold text-muted">Reminder not added.</p>;
  if (done?.state === "saved") {
    return (
      <section aria-label="Reminder added" data-testid="reminder-card" className="my-2 flex w-full max-w-xl flex-col gap-1 rounded-2xl bg-white/80 p-4 ring-1 ring-white">
        <p className="m-0 text-xs font-bold tracking-wide text-bronze-deep uppercase">Added to your calendar</p>
        <p className="m-0 text-sm font-semibold">{done.title}</p>
        <p className="m-0 text-sm text-muted">{whenLabel(done.date, done.time)}</p>
        <p className="m-0 text-sm text-muted">
          {VISIBILITY_LABEL[done.visibility]}: {VISIBILITY_HINT[done.visibility]}{" "}
          <a href={`/meetings/calendar?month=${done.date.slice(0, 7)}`} className="underline">
            Open the calendar
          </a>
        </p>
      </section>
    );
  }

  const input = "rounded-md border border-ink/15 bg-white px-2 py-1.5 text-sm";
  return (
    <section aria-label="Reminder to add" data-testid="reminder-card" className="my-2 flex w-full max-w-xl flex-col gap-3 rounded-2xl bg-white/80 p-4 ring-1 ring-white">
      <p className="m-0 text-xs font-bold tracking-wide text-bronze-deep uppercase">Calendar reminder · not added yet</p>
      <label className="grid gap-1 text-xs font-semibold text-muted">
        Title
        <input className={input} value={title} maxLength={REMINDER_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Date
          <input type="date" className={input} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-muted">
          Time (CT, optional)
          <input type="time" className={input} value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>
      <label className="grid gap-1 text-xs font-semibold text-muted">
        Who can see it
        <select className={input} value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)}>
          {VISIBILITIES.map((v) => (
            <option key={v} value={v}>
              {VISIBILITY_LABEL[v]}: {VISIBILITY_HINT[v]}
            </option>
          ))}
        </select>
      </label>
      {error ? (
        <p role="alert" className="m-0 text-sm text-bronze-deep">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button variant="primary" disabled={busy || !title.trim() || !date} onClick={submit}>
          {busy ? "Adding…" : "Add to calendar"}
        </Button>
        <Button onClick={dismiss}>Don&apos;t add</Button>
      </div>
    </section>
  );
}
