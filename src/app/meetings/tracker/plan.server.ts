import "server-only";

import { readDoc } from "@/lib/meetings/doc";
import { listMyMeetings, loadMeeting } from "@/lib/meetings/data.server";
import type { Vto } from "@/lib/meetings/types";

/** The Leadership meeting's Business Plan, read with this person's own access (null when they cannot open it). */
export async function leadershipPlan(): Promise<Vto | null> {
  const mine = await listMyMeetings();
  if (!mine.ok || !mine.meetings.some((m) => m.key === "leadership")) return null;
  const loaded = await loadMeeting("leadership");
  return loaded.ok ? readDoc(loaded.loaded.doc).vto : null;
}
