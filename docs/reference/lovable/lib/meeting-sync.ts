import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";

export interface StoredRecap {
  id: string;
  meeting_key: string;
  held_at: string;
  cascade: string | null;
  rating_avg: number | null;
  attendee_count: number;
  open_todos: { text: string; owner: string; due: string }[];
  resolved_issues: string[];
  created_by: string | null;
  session_id?: string | null;
  attendees?: { name: string; rating: number | null }[];
  duration_seconds?: number;
}

export async function loadMeetingState(meetingKey: string) {
  const { data, error } = await supabase
    .from("meeting_state")
    .select("data, updated_at")
    .eq("meeting_key", meetingKey)
    .maybeSingle();
  if (error) throw error;
  return (data?.data ?? null) as Record<string, unknown> | null;
}

export async function saveMeetingState(
  meetingKey: string,
  data: Record<string, unknown>,
  updatedBy: string | null,
) {
  const { error } = await supabase
    .from("meeting_state")
    .upsert(
      { meeting_key: meetingKey, data: data as unknown as Json, updated_by: updatedBy, updated_at: new Date().toISOString() },
      { onConflict: "meeting_key" },
    );
  if (error) throw error;
}

export async function listRecaps(meetingKey?: string): Promise<StoredRecap[]> {
  let q = supabase
    .from("meeting_recaps")
    .select("*")
    .order("held_at", { ascending: false })
    .limit(100);
  if (meetingKey) q = q.eq("meeting_key", meetingKey);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as unknown as StoredRecap[];
}

export async function insertRecap(row: {
  meeting_key: string;
  cascade: string;
  rating_avg: number | null;
  attendee_count: number;
  open_todos: Json;
  resolved_issues: Json;
  created_by: string | null;
  session_id: string;
  attendees: Json;
  duration_seconds: number;
}) {
  // One recap per meeting session: a unique index on (meeting_key, session_id)
  // means a second attendee ending the same meeting is a no-op.
  const { error } = await supabase
    .from("meeting_recaps")
    .upsert(row as never, { onConflict: "meeting_key,session_id", ignoreDuplicates: true });
  if (error) throw error;
}

/**
 * Clears the "meeting is over" flag so the team can run the meeting again.
 * Verifies the write actually landed (a stale tab can race us) and retries once.
 * `freshStart` also clears last meeting's ratings and Business Best check-offs.
 */
export async function resetMeetingSession(meetingKey: string, freshStart: boolean) {
  const clearedTimer = {
    startedAt: null,
    accum: 0,
    running: false,
    started: false,
    ended: false,
    sessionId: null,
    leader: null,
    leaderView: null,
  };

  const write = async () => {
    const doc = ((await loadMeetingState(meetingKey)) ?? {}) as Record<string, unknown>;
    const attendees =
      freshStart && Array.isArray(doc.attendees)
        ? (doc.attendees as Record<string, unknown>[]).map((a) => ({ ...a, shared: false, rating: null }))
        : doc.attendees;
    await saveMeetingState(meetingKey, { ...doc, attendees, timer: clearedTimer }, null);
    const after = ((await loadMeetingState(meetingKey)) ?? {}) as { timer?: { ended?: boolean } };
    return after.timer?.ended !== true;
  };

  if (await write()) return;
  // A still-open tab may have pushed the old "ended" state back — try once more.
  await new Promise((r) => setTimeout(r, 700));
  if (await write()) return;
  throw new Error("The meeting is still marked as over. Ask anyone still on the meeting page to close that tab, then try again.");
}
