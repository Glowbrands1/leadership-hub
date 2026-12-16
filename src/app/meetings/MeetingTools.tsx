"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Modal } from "@/components/ui";
import type { ChangeOutcome } from "@/lib/meetings/data.server";
import { setAttendeeRemovedAction, setMeetingArchivedAction } from "./actions";

const FAILED = "That did not go through. Nothing was changed: try again.";
const small = "rounded-md border border-ink/20 px-2 py-0.5 text-xs font-semibold";

/**
 * Who is on the meeting, and (hub admins) archiving it (Pau, 17 Dec 2026: "can we also have the option to remove people
 * from meeting like myself"; "also add an option to remove a meeting", "or archive"). Only a hub admin
 * sees Remove, Add back and Archive (Pau, 17 Dec 2026: "the remove button should only be visible for admin"); the
 * meeting's other attendees see the names. The list is a dropdown, so opening it moves nothing on the page.
 */
export function MeetingTools({
  meetingKey,
  meetingName,
  attendees,
  removed,
  me,
  isAdmin,
  onlyAccess,
  setRemoved = setAttendeeRemovedAction,
  setArchived = setMeetingArchivedAction,
}: {
  meetingKey: string;
  meetingName: string;
  /** Full names on the meeting now, and the ones taken off it. */
  attendees: string[];
  removed: string[];
  /** The signed-in person's full name, or "" when they are not on the list. */
  me: string;
  isAdmin: boolean;
  /** Attendees whose only active role is this meeting: off it, they lose the whole Hub. */
  onlyAccess: string[];
  setRemoved?: (key: string, name: string, removed: boolean) => Promise<ChangeOutcome>;
  setArchived?: (key: string, archived: boolean) => Promise<ChangeOutcome>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<null | { remove: string } | "archive">(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isMe = (name: string) => name.toLowerCase() === me.trim().toLowerCase();
  const canRemove = isAdmin && attendees.length > 1;
  const menu = useRef<HTMLDivElement>(null);
  // A click elsewhere or Esc closes the list, except while its confirm message is open.
  useEffect(() => {
    if (!open || asking) return;
    const onDown = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, asking]);
  if (!isAdmin && !attendees.some(isMe)) return null;

  const run = async (change: () => Promise<ChangeOutcome>, leave: boolean) => {
    setBusy(true);
    setError("");
    try {
      const r = await change();
      if (!r.ok) return setError(r.message);
      setAsking(null);
      if (leave) router.push("/meetings");
      router.refresh();
    } catch {
      setError(FAILED);
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    setAsking(null);
    setError("");
  };
  const name = asking && asking !== "archive" ? asking.remove : "";
  const loseHub = name !== "" && onlyAccess.includes(name);

  return (
    <div className="mt-1 flex flex-wrap items-start gap-2 print:hidden">
      <div ref={menu} className="relative">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={small}>
          Attendees
        </button>
        {open && (
          <ul aria-label="Attendees" className="absolute top-full left-0 z-30 m-0 mt-1 flex max-h-96 w-72 max-w-[calc(100vw-2rem)] list-none flex-col overflow-y-auto rounded-[10px] border border-line bg-white p-2 text-sm shadow-xl">
            {attendees.map((n) => (
              <li key={n} className="flex min-h-8 items-center justify-between gap-3 px-1">
                <span>{isMe(n) ? `${n} (you)` : n}</span>
                {canRemove && (
                  <button type="button" aria-label={`Remove ${n}`} onClick={() => setAsking({ remove: n })} className={small}>
                    Remove
                  </button>
                )}
              </li>
            ))}
            {isAdmin &&
              removed.map((n) => (
                <li key={n} className="flex min-h-8 items-center justify-between gap-3 px-1 text-muted">
                  <span>{n} · removed</span>
                  <button type="button" aria-label={`Add ${n} back`} disabled={busy} onClick={() => void run(() => setRemoved(meetingKey, n, false), false)} className={small}>
                    Add back
                  </button>
                </li>
              ))}
            {error && !asking && (
              <li role="alert" className="px-1 font-semibold text-[#8a1c1c]">
                {error}
              </li>
            )}
          </ul>
        )}
      </div>
      {isAdmin && (
        <button type="button" onClick={() => setAsking("archive")} className={small}>
          Archive meeting
        </button>
      )}
      <Modal
        open={asking !== null}
        title={asking === "archive" ? `Archive the ${meetingName}?` : isMe(name) ? `Leave the ${meetingName}?` : `Remove ${name}?`}
        onClose={cancel}
        footer={
          <>
            <Button onClick={cancel} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => void (asking === "archive" ? run(() => setArchived(meetingKey, true), true) : run(() => setRemoved(meetingKey, name, true), false))}
            >
              {busy ? "Saving…" : asking === "archive" ? "Archive meeting" : "Remove"}
            </Button>
          </>
        }
      >
        <p className="m-0 text-sm">
          {asking === "archive"
            ? "It leaves everyone's meetings list and calendar. Nothing is deleted: an admin can restore it, with its history, from the Meetings page."
            : isMe(name)
              ? "You come off the attendee list. As a Hub admin you can still open this meeting, and add yourself back."
              : `${name} will no longer be on this meeting. Hub admins can still open it. Past recaps, rocks and to-dos are kept, and a Hub admin can add them back.`}
        </p>
        {loseHub && (
          <p className="m-0 text-sm font-semibold text-[#8a1c1c]">
            {`This meeting is ${name}'s only access. They will lose access to the whole Hub, including AI Training, until a Hub admin adds them back.`}
          </p>
        )}
        {error && (
          <p role="alert" className="m-0 text-sm font-semibold text-[#8a1c1c]">
            {error}
          </p>
        )}
      </Modal>
    </div>
  );
}
