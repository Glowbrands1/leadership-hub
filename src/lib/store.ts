"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Tiny localStorage-backed store so edits made in the preview (to-dos, issues,
 * leases, plan text…) survive navigation and reloads. Mock data only — nothing
 * leaves the browser.
 */
const PREFIX = "leadership-hub:v1:";
const cache = new Map<string, unknown>();
const listeners = new Map<string, Set<() => void>>();

function read<T>(key: string, initial: T): T {
  if (cache.has(key)) return cache.get(key) as T;
  let value = initial;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (raw !== null) value = JSON.parse(raw) as T;
  } catch {
    // Storage unavailable (private mode) or corrupt: fall back to mock data.
  }
  cache.set(key, value);
  return value;
}

function write<T>(key: string, value: T) {
  cache.set(key, value);
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Keep the in-memory value even if it can't be persisted.
  }
  listeners.get(key)?.forEach((notify) => notify());
}

export function usePersistentState<T>(key: string, initial: T): [T, (update: T | ((prev: T) => T)) => void] {
  const subscribe = useCallback(
    (notify: () => void) => {
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(notify);
      return () => set.delete(notify);
    },
    [key],
  );

  const value = useSyncExternalStore(
    subscribe,
    () => read(key, initial),
    () => initial,
  );

  const setValue = useCallback(
    (update: T | ((prev: T) => T)) => {
      const prev = read(key, initial);
      const next = typeof update === "function" ? (update as (p: T) => T)(prev) : update;
      write(key, next);
    },
    [key, initial],
  );

  return [value, setValue];
}

/** Clears every persisted value (used by tests). */
export function resetPersistentState() {
  cache.clear();
  try {
    Object.keys(window.localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore
  }
  listeners.forEach((set) => set.forEach((notify) => notify()));
}

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}
