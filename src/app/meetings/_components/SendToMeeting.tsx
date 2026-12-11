"use client";

import { useState } from "react";
import { Button, cx, inputClass } from "@/components/ui";
import type { SendOutcome } from "@/lib/meetings/send-issue";

export type SendTarget = { key: string; name: string };
export type SendIssueFn = (issueId: string, toKey: string) => Promise<SendOutcome>;

/**
 * "Send to meeting" for one IDS issue (Marissa, 10 Dec 2026): pick another of the person's meetings and the issue is
 * copied onto its IDS, "Sent from" this one (src/lib/meetings/send-issue.ts). Opens under the issue's row.
 */
export function SendToMeeting({
  issueId,
  title,
  targets,
  send,
  onSent,
  onClose,
}: {
  issueId: string;
  /** The issue's title as plain text, for the controls' names. */
  title: string;
  targets: SendTarget[];
  send: SendIssueFn;
  /** After a send went through (or the issue was already there): record it on the original. */
  onSent: (outcome: Extract<SendOutcome, { ok: true }>) => void;
  onClose: () => void;
}) {
  const [to, setTo] = useState(targets[0]?.key ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const go = async () => {
    const target = targets.find((t) => t.key === to);
    if (!target || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await send(issueId, target.key);
      if (r.ok) {
        onSent(r);
        setMessage({ ok: true, text: r.already ? `Already on ${target.name}'s IDS.` : `Sent to ${target.name}. It is on its short-term IDS, marked “Sent from” this meeting.` });
      } else setMessage({ ok: false, text: r.message });
    } catch {
      setMessage({ ok: false, text: "The issue could not be sent just now. Nothing was changed: try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="group" aria-label={`Send to meeting: ${title}`} className="flex flex-wrap items-center gap-2 border-t border-rule px-2.5 py-2" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <span className="text-xs font-semibold text-muted">Send to:</span>
      <select aria-label={`Meeting to send ${title} to`} value={to} onChange={(e) => setTo(e.target.value)} className={cx(inputClass, "w-56 max-sm:flex-1")} autoFocus>
        {targets.map((t) => (
          <option key={t.key} value={t.key}>
            {t.name}
          </option>
        ))}
      </select>
      <Button variant="primary" disabled={busy || !to} onClick={go}>
        {busy ? "Sending…" : "Send"}
      </Button>
      <Button variant="outline" onClick={onClose}>
        {message?.ok ? "Done" : "Cancel"}
      </Button>
      {message && (
        <span role={message.ok ? "status" : "alert"} className={cx("basis-full text-xs", message.ok ? "text-[#1f6b3a]" : "text-red-700")}>
          {message.text}
        </span>
      )}
    </div>
  );
}
