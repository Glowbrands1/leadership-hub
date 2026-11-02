import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { failure, json, meetingKeySchema, requireAuth } from "../state";
import { supabaseForUser } from "../supabase";

export default defineTool({
  name: "list_recaps",
  title: "List meeting recaps",
  description: "List archived recaps from past meetings: date, attendance, rating, cascading message and resolved issues.",
  inputSchema: {
    meeting_key: meetingKeySchema.optional(),
    limit: z.number().int().min(1).max(50).optional().describe("How many recaps to return (default 10)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ meeting_key, limit }, ctx) => {
    const unauth = requireAuth(ctx);
    if (unauth) return unauth;
    try {
      const supabase = supabaseForUser(ctx);
      let query = supabase
        .from("meeting_recaps")
        .select("id, meeting_key, held_at, attendee_count, rating_avg, cascade, resolved_issues, open_todos")
        .order("held_at", { ascending: false })
        .limit(limit ?? 10);
      if (meeting_key) query = query.eq("meeting_key", meeting_key);
      const { data, error } = await query;
      if (error) return failure(error.message);
      return json({ recaps: data ?? [] });
    } catch (e) {
      return failure(e instanceof Error ? e.message : String(e));
    }
  },
});
