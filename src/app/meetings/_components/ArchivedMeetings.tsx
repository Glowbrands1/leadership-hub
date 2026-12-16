"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";
import type { ChangeOutcome } from "@/lib/meetings/data.server";
import { setMeetingArchivedAction } from "../actions";

/** Archived meetings, for hub admins, each with Restore. Nothing is shown when there are none. */
export function ArchivedMeetings({ meetings, setArchived = setMeetingArchivedAction }: { meetings: { key: string; name: string }[]; setArchived?: (key: string, archived: boolean) => Promise<ChangeOutcome> }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  if (meetings.length === 0) return null;
  const restore = async (key: string) => {
    setBusy(key);
    setError("");
    try {
      const r = await setArchived(key, false);
      if (r.ok) router.refresh();
      else setError(r.message);
    } catch {
      setError("The meeting was not restored. Try again.");
    } finally {
      setBusy("");
    }
  };
  return (
    <section aria-label="Archived meetings" className="flex flex-col gap-2">
      <h2 className="m-0 text-sm font-bold tracking-[0.06em] text-muted">ARCHIVED</h2>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {meetings.map((m) => (
          <li key={m.key} className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-white px-4 py-2 text-sm">
            <span className="font-semibold">{m.name}</span>
            <Button aria-label={`Restore ${m.name}`} disabled={busy !== ""} onClick={() => void restore(m.key)}>
              {busy === m.key ? "Restoring…" : "Restore"}
            </Button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="m-0 text-sm font-semibold text-[#8a1c1c]">
          {error}
        </p>
      )}
    </section>
  );
}
