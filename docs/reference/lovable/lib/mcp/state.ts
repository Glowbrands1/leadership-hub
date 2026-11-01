import { z } from "zod";
import type { ToolContext } from "@lovable.dev/mcp-js";
import { supabaseForUser } from "./supabase";

export const meetingKeySchema = z
  .enum(["leadership", "stc-dm", "bcs-dm", "bcs-gm", "maintenance"])
  .describe("Which L10 meeting to act on.");

export type MeetingKey = z.infer<typeof meetingKeySchema>;

export interface MeetingDoc {
  scorecard?: unknown[];
  weekEndings?: string[];
  rocks?: unknown[];
  todos?: unknown[];
  issues?: unknown[];
  seats?: unknown[];
  cascade?: string;
  [key: string]: unknown;
}

export async function loadDoc(ctx: ToolContext, meetingKey: MeetingKey): Promise<MeetingDoc> {
  const supabase = supabaseForUser(ctx);
  const { data, error } = await supabase
    .from("meeting_state")
    .select("data")
    .eq("meeting_key", meetingKey)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.data ?? {}) as MeetingDoc;
}

export async function saveDoc(ctx: ToolContext, meetingKey: MeetingKey, doc: MeetingDoc) {
  const supabase = supabaseForUser(ctx);
  const { error } = await supabase.from("meeting_state").upsert(
    {
      meeting_key: meetingKey,
      data: doc as never,
      updated_by: ctx.getUserEmail() ?? ctx.getUserId() ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "meeting_key" },
  );
  if (error) throw new Error(error.message);
}

export function uid() {
  return Math.random().toString(36).slice(2, 10);
}

export function json(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  };
}

export function failure(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true as const };
}

export function requireAuth(ctx: ToolContext) {
  return ctx.isAuthenticated() ? null : failure("Not authenticated.");
}
