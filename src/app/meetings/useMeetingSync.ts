"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readDoc } from "@/lib/meetings/doc";
import { mergeThreeWay } from "@/lib/meetings/merge";
import type { SaveOutcome } from "@/lib/meetings/data.server";
import type { LoadedMeeting, MeetingDoc } from "@/lib/meetings/types";

export type SaveFn = (key: string, expectedVersion: number, doc: Record<string, unknown>) => Promise<SaveOutcome>;

export type SyncStatus =
  | { kind: "empty" } // nothing saved yet, nothing edited
  | { kind: "saved" }
  | { kind: "saving" }
  | { kind: "failed"; message: string }
  | { kind: "conflict" };

export interface Conflict {
  /** Places where both people changed the same thing, in plain words. */
  places: string[];
  mine: MeetingDoc;
  theirs: MeetingDoc;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Keeps one meeting's document in step with the database.
 *  - Opening a meeting never writes. Only an edit starts a save.
 *  - Every save names the version it was based on. If someone else saved first, their
 *    changes and yours are merged item by item; only a clash on the same value asks you.
 *  - The status is honest: "saved" only after the database confirmed it.
 */
export function useMeetingSync({ meetingKey, initial, save, debounceMs = 800 }: { meetingKey: string; initial: LoadedMeeting; save: SaveFn; debounceMs?: number }) {
  const [doc, setDoc] = useState<MeetingDoc>(() => readDoc(initial.doc));
  const [status, setStatus] = useState<SyncStatus>({ kind: initial.version === 0 ? "empty" : "saved" });
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [tick, setTick] = useState(0);

  const docRef = useRef<MeetingDoc>(doc);
  const baseRef = useRef<{ version: number; doc: MeetingDoc }>({ version: initial.version, doc: readDoc(initial.doc) });
  const savingRef = useRef(false);
  const conflictRef = useRef<Conflict | null>(null);

  const edit = useCallback((fn: (d: MeetingDoc) => MeetingDoc) => {
    const next = fn(docRef.current);
    docRef.current = next;
    setDoc(next);
    // From the moment something changes, the page must not claim it is saved.
    setStatus((s) => (s.kind === "conflict" ? s : { kind: "saving" }));
    setTick((t) => t + 1);
  }, []);

  const flush = useCallback(async () => {
    if (savingRef.current || conflictRef.current) return;
    const sent = docRef.current;
    if (same(sent, baseRef.current.doc)) {
      setStatus({ kind: "saved" }); // edited back to what is already saved
      return;
    }
    savingRef.current = true;
    setStatus({ kind: "saving" });
    let res: SaveOutcome;
    try {
      res = await save(meetingKey, baseRef.current.version, sent as Record<string, unknown>);
    } catch {
      res = { ok: false, kind: "unavailable", message: "The save did not go through. Your changes are still on this page." };
    }
    savingRef.current = false;

    if (res.ok) {
      baseRef.current = { version: res.version, doc: sent };
      if (same(docRef.current, sent)) setStatus({ kind: "saved" });
      else setTick((t) => t + 1); // edited while saving: save again
      return;
    }
    if (res.kind === "stale") {
      const remote = readDoc(res.latest.doc);
      const base = baseRef.current.doc;
      const theirsFirst = mergeThreeWay(base, docRef.current, remote, "", "remote");
      const mineFirst = mergeThreeWay(base, docRef.current, remote, "", "local");
      const merged = readDoc(theirsFirst.merged as Record<string, unknown>);
      baseRef.current = { version: res.latest.version, doc: remote };
      docRef.current = merged;
      setDoc(merged);
      if (theirsFirst.conflicts.length === 0) {
        setTick((t) => t + 1); // their changes and mine are both in: save again on top of theirs
        return;
      }
      // Only the clashing values differ between the two choices; everything else is already merged.
      const c = { places: theirsFirst.conflicts, mine: readDoc(mineFirst.merged as Record<string, unknown>), theirs: merged };
      conflictRef.current = c;
      setConflict(c);
      setStatus({ kind: "conflict" });
      return;
    }
    setStatus({ kind: "failed", message: res.message });
  }, [meetingKey, save]);

  useEffect(() => {
    if (tick === 0) return; // nothing edited yet: never write on open
    const t = setTimeout(() => void flush(), debounceMs);
    return () => clearTimeout(t);
  }, [tick, flush, debounceMs]);

  const resolveConflict = useCallback((choice: "mine" | "theirs") => {
    const c = conflictRef.current;
    if (!c) return;
    conflictRef.current = null;
    setConflict(null);
    const next = choice === "mine" ? c.mine : c.theirs;
    docRef.current = next;
    setDoc(next);
    if (choice === "mine") {
      setStatus({ kind: "saving" });
      setTick((t) => t + 1);
    } else {
      setStatus({ kind: "saved" });
    }
  }, []);

  const retry = useCallback(() => void flush(), [flush]);

  /** Saves now and says whether everything on the page is saved. */
  const flushNow = useCallback(async () => {
    while (savingRef.current) await new Promise((r) => setTimeout(r, 25));
    await flush();
    return !conflictRef.current && same(docRef.current, baseRef.current.doc);
  }, [flush]);

  // Leaving with a change that is not saved yet asks first.
  const unsaved = status.kind === "saving" || status.kind === "failed" || status.kind === "conflict";
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return { doc, edit, status, conflict, resolveConflict, retry, flushNow };
}
