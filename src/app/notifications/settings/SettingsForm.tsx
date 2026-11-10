"use client";

import { useState } from "react";
import { KIND_LABEL } from "@/lib/notifications/logic";
import { VISIBLE_PREF_KINDS, type NotificationPrefs, type PrefKind } from "@/lib/notifications/types";
import { setPrefAction } from "../actions";

export type SetPrefFn = (kind: string, enabled: boolean) => Promise<{ ok: boolean }>;

/** One switch per kind of note. A change is saved at once; if it fails the switch goes back. */
export function SettingsForm({ initial, setPref = setPrefAction }: { initial: NotificationPrefs; setPref?: SetPrefFn }) {
  const [prefs, setPrefs] = useState(initial);
  const [message, setMessage] = useState("");

  const toggle = async (kind: PrefKind, enabled: boolean) => {
    setPrefs((p) => ({ ...p, [kind]: enabled }));
    const r = await setPref(kind, enabled).catch(() => ({ ok: false }));
    if (!r.ok) {
      setPrefs((p) => ({ ...p, [kind]: !enabled }));
      setMessage(`Could not save "${KIND_LABEL[kind].title}". Try again in a minute.`);
    } else {
      setMessage(`Saved: ${KIND_LABEL[kind].title} is ${enabled ? "on" : "off"}.`);
    }
  };

  return (
    <form className="flex flex-col gap-1" onSubmit={(e) => e.preventDefault()}>
      <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
        <legend className="sr-only">Tell me when</legend>
        {VISIBLE_PREF_KINDS.map((kind) => {
          const id = `pref-${kind}`;
          return (
            <div key={kind} className="flex min-h-11 items-start gap-3 rounded-lg px-1 py-2">
              <input id={id} type="checkbox" checked={prefs[kind]} onChange={(e) => void toggle(kind, e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[#b8860b]" aria-describedby={`${id}-hint`} />
              <label htmlFor={id} className="flex flex-col">
                <span className="text-sm font-semibold">{KIND_LABEL[kind].title}</span>
                <span id={`${id}-hint`} className="text-[13px] text-muted">
                  {KIND_LABEL[kind].hint}
                </span>
              </label>
            </div>
          );
        })}
      </fieldset>
      <p className="m-0 min-h-5 text-[13px] text-muted" role="status" aria-live="polite">
        {message}
      </p>
    </form>
  );
}
