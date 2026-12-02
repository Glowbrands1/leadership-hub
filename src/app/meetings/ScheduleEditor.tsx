"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MeetingPanel } from "./calendar/MeetingPanel";
import { saveOccurrenceAction, saveScheduleAction } from "./calendar/actions";
import type { MeetingDetails } from "@/lib/calendar/schedules";

/**
 * "Edit time" inside the meeting itself, not only on the Calendar (the owner, 2 Dec 2026: "Can we also set time inside
 * the meetings not just calendar"; a district manager, 1 Dec 2026: "I can't figure out how to change the date and
 * time"). The Calendar's own panel and form, so both places save the same way and every attendee is told.
 */
export function ScheduleEditor({ schedule, canEdit, actions = { save: saveScheduleAction, saveOccurrence: saveOccurrenceAction } }: {
  schedule: MeetingDetails;
  canEdit: boolean;
  actions?: Pick<React.ComponentProps<typeof MeetingPanel>, "save" | "saveOccurrence">;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!canEdit) return null;
  return (
    <div className="mt-1 print:hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="rounded-md border border-ink/20 px-2 py-0.5 text-xs font-semibold">
        {schedule.weekday === null ? "Set day and time" : "Edit time"}
      </button>
      {open ? (
        <div className="mt-2 max-w-2xl">
          <MeetingPanel
            meeting={schedule}
            canEdit
            startEditing
            {...actions}
            onSaved={() => {
              setOpen(false);
              router.refresh();
            }}
            onClose={() => setOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
