"use client";

import { useState } from "react";
import { Card } from "@/components/ui";
import type { Access, Catalog } from "@/lib/brain/autofill";
import { setBuiltInConfidentialAction } from "./actions";
import { readable } from "./shared";

export interface BuiltInKey {
  id: string;
  name: string;
  access: Access;
}

/** The brain's own keys (Leadership, District manager, Demo): nobody's link, so read-only but for the confidential flag. */
export function BuiltInKeys({ keys, catalog }: { keys: BuiltInKey[]; catalog: Catalog }) {
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(keys.map((k) => [k.id, k.access.confidential])));
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function change(id: string, confidential: boolean) {
    setSaving(id);
    setError(null);
    const res = await setBuiltInConfidentialAction(id, confidential).catch(() => ({ ok: false as const, message: "The Hub did not answer. Refresh the page before trying again." }));
    setSaving(null);
    if (res.ok) setOn((all) => ({ ...all, [id]: confidential }));
    else setError(res.message);
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="m-0 text-base font-semibold">Built-in keys</h2>
      <p className="m-0 max-w-[70ch] text-sm text-muted">Set up in Company Brain itself, not for one person. Only whether they can read confidential notes can be changed here.</p>
      {error && <p role="alert" className="m-0 text-sm font-semibold">{error}</p>}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {keys.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-line/60 pt-2 text-sm">
            <span className="min-w-0 flex-1">
              <strong>{k.name}</strong> <span className="block text-xs text-muted">Reads: {readable(k.access, catalog)} · Hub data: {k.access.role === "leadership" ? "all rooms" : k.access.hub ? "own rooms" : "none"}</span>
            </span>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" aria-label={`Confidential notes for ${k.name}`} checked={on[k.id]} disabled={saving !== null} onChange={(e) => change(k.id, e.target.checked)} className="size-4 accent-bronze" />
              Confidential notes
            </label>
          </li>
        ))}
      </ul>
    </Card>
  );
}
