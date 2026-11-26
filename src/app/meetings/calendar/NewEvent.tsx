"use client";

import { useId, useState } from "react";
import { Button, Field, Modal, inputClass } from "@/components/ui";
import { REMINDER_TITLE_MAX, VISIBILITIES, VISIBILITY_LABEL, type ReminderInput, type ReminderSaveResult, type Visibility } from "@/lib/calendar/reminders";

export const SAVE_FAIL: Record<Extract<ReminderSaveResult, { ok: false }>["reason"], string> = {
  invalid: `Check the reminder: a title (1 to ${REMINDER_TITLE_MAX} characters) and a date.`,
  limit: "You've added the most reminders allowed this hour (60). Try again later.",
  signin: "Sign in to add reminders.",
  unavailable: "The reminder couldn't be saved just now. Try again in a minute.",
};

export const VISIBILITY_HINT: Record<Visibility, string> = {
  only_me: "Only you see it.",
  my_team: "You and the people in your L10s see it.",
};

const newRef = () => `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * "+ New event": a personal reminder on the person's calendar. "Only me" by default; "My team" shows it to the people
 * who share an L10 with them. Saved as the signed-in person (public.calendar_reminder_save).
 */
export function NewEvent({ today, save, onSaved }: { today: string; save: (input: ReminderInput) => Promise<ReminderSaveResult>; onSaved: (date: string) => void }) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("only_me");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ref, setRef] = useState(newRef);

  const reset = () => {
    setTitle("");
    setDate(today);
    setTime("");
    setVisibility("only_me");
    setError(null);
    setRef(newRef());
  };
  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await save({ title: title.trim(), date, time: time || null, visibility, ref });
    setBusy(false);
    if (!r.ok) return setError(SAVE_FAIL[r.reason]);
    setOpen(false);
    onSaved(date);
    reset();
  };

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        + New event
      </Button>
      <Modal
        open={open}
        title="New reminder"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={busy || !title.trim() || !date} onClick={submit}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </>
        }
      >
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label="Title">
            <input className={inputClass} value={title} maxLength={REMINDER_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} placeholder="Order lamps" autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date">
              <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Time (CT, optional)">
              <input type="time" className={inputClass} value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
          <fieldset className="m-0 grid gap-1 border-0 p-0">
            <legend className="mb-1 text-xs font-semibold text-muted">Who can see it</legend>
            {VISIBILITIES.map((v) => (
              <label key={v} className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${uid}-vis`} checked={visibility === v} onChange={() => setVisibility(v)} />
                {VISIBILITY_LABEL[v]} <span className="text-xs text-muted">{VISIBILITY_HINT[v]}</span>
              </label>
            ))}
          </fieldset>
          {error ? (
            <p role="alert" className="m-0 text-sm text-bronze-deep">
              {error}
            </p>
          ) : null}
        </form>
      </Modal>
    </>
  );
}
