import type { UIMessage } from "ai";

/**
 * Phase 1 memory: the current conversation lives in this browser only.
 * The hub has no sign-in yet, so "per user" means per browser profile; the key
 * takes a user id so it can be scoped properly when auth lands.
 */
const KEY = (userId: string) => `lh-assistant:v1:${userId}`;
const MAX_BYTES = 2_000_000;

export function loadConversation(userId = "local"): UIMessage[] {
  try {
    const raw = window.localStorage.getItem(KEY(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as UIMessage[]) : [];
  } catch {
    return [];
  }
}

/** Attachments (data URLs) are dropped from the stored copy to stay under the quota. */
export function saveConversation(messages: UIMessage[], userId = "local") {
  try {
    const slim = messages.map((m) => ({ ...m, parts: m.parts.map((p) => (p.type === "file" ? { ...p, url: "" } : p)) }));
    const json = JSON.stringify(slim);
    if (json.length > MAX_BYTES) return;
    window.localStorage.setItem(KEY(userId), json);
  } catch {
    /* storage unavailable or full: the chat still works */
  }
}

export function clearConversation(userId = "local") {
  try {
    window.localStorage.removeItem(KEY(userId));
  } catch {
    /* ignore */
  }
}
