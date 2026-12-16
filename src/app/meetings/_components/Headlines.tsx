"use client";

import { useState } from "react";
import { Button, cx, inputClass } from "@/components/ui";
import { MentionField, MentionText, useMentionPlain } from "@/components/Mentions";
import { initials } from "@/lib/meetings/bloom";
import { newItemId } from "@/lib/meetings/doc";
import type { Headline } from "@/lib/meetings/types";

/**
 * People Headlines, as Bloom Growth has it (Pau, 16 Dec 2026: "this should be peoples headlines like bloom growth"): one
 * list, each headline with its owner, and one bar to add with an owner picker. Until then it was Lovable's two columns,
 * Customer and Employee; headlines saved with a `kind` keep it, and show in the same list.
 */
export function Headlines({ headlines, onChange, author, people }: { headlines: Headline[]; onChange: (next: Headline[]) => void; author: string; people: string[] }) {
  const plain = useMentionPlain();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [ownerAz, setOwnerAz] = useState(true);
  // The person adding is the owner unless they pick someone else, and is offered even when not on the attendee list.
  const owner = picked ?? author;
  const owners = author && !people.includes(author) ? [author, ...people] : people;
  const shown = ownerAz ? [...headlines].sort((a, b) => (a.author ?? "").localeCompare(b.author ?? "")) : headlines;
  const submit = () => {
    if (!text.trim()) return;
    onChange([...headlines, { id: newItemId(), text: text.trim(), author: owner }]);
    setText("");
  };
  return (
    <section aria-label="People Headlines" className="overflow-hidden rounded-[10px] border border-line bg-white shadow-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-cream p-3 print:hidden">
        <select aria-label="New headline owner" value={owner} onChange={(e) => setPicked(e.target.value)} className={cx(inputClass, "w-48")}>
          {owners.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <MentionField aria-label="New headline" value={text} onChange={setText} onKeyDown={(e) => e.key === "Enter" && submit()} placeholder="New headline… press Enter to add" wrapperClassName="min-w-[220px] flex-1" />
        <Button variant="primary" disabled={!text.trim()} onClick={submit}>
          Add
        </Button>
        <Button variant="outline" aria-pressed={ownerAz} onClick={() => setOwnerAz((v) => !v)}>
          Owner: A–Z
        </Button>
      </div>
      {headlines.length === 0 ? (
        <p className="m-0 p-4 text-sm text-muted">No headlines yet.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {shown.map((h) => (
            <li key={h.id} className="flex items-center gap-3 border-t border-rule px-3 py-2.5 text-sm first:border-t-0">
              <span aria-hidden className="flex size-8 flex-none items-center justify-center rounded-full bg-cream text-[11px] font-bold ring-1 ring-line">
                {initials(h.author ?? "")}
              </span>
              <span className="min-w-0 flex-1">
                <MentionText text={h.text} />
                <span className="block text-xs text-muted">{h.author}</span>
              </span>
              <button type="button" aria-label={`Remove headline ${plain(h.text)}`} className="px-1 text-xs text-muted hover:text-[#8a1c1c] print:hidden" onClick={() => onChange(headlines.filter((x) => x.id !== h.id))}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
