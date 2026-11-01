import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { failure, json, loadDoc, meetingKeySchema, requireAuth } from "../state";

interface Issue { id: string; title: string; notes: string; rank?: number; resolved: boolean; addedBy?: string }

export default defineTool({
  name: "list_issues",
  title: "List issues (IDS)",
  description: "List the issues on a meeting's IDS list. Open issues only unless include_solved is true.",
  inputSchema: {
    meeting_key: meetingKeySchema,
    include_solved: z.boolean().optional().describe("Include solved/archived issues."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ meeting_key, include_solved }, ctx) => {
    const unauth = requireAuth(ctx);
    if (unauth) return unauth;
    try {
      const doc = await loadDoc(ctx, meeting_key);
      const issues = ((doc.issues ?? []) as Issue[]).filter((i) => include_solved || !i.resolved);
      return json({
        meeting_key,
        issues: issues.map((i) => ({
          id: i.id,
          title: i.title,
          notes: i.notes,
          rank: i.rank ?? null,
          solved: i.resolved,
          added_by: i.addedBy ?? null,
        })),
      });
    } catch (e) {
      return failure(e instanceof Error ? e.message : String(e));
    }
  },
});
