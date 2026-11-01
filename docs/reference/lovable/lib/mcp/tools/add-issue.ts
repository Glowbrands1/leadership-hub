import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { failure, json, loadDoc, meetingKeySchema, requireAuth, saveDoc, uid } from "../state";

interface Issue { id: string; title: string; notes: string; rank?: number; resolved: boolean; addedBy?: string }

export default defineTool({
  name: "add_issue",
  title: "Add issue to IDS",
  description: "Park a new issue on a meeting's IDS list so the team can discuss it.",
  inputSchema: {
    meeting_key: meetingKeySchema,
    title: z.string().trim().min(1).describe("Short description of the issue."),
    notes: z.string().trim().optional().describe("Optional extra context."),
    added_by: z.string().trim().optional().describe("Who is raising it, e.g. Curt."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ meeting_key, title, notes, added_by }, ctx) => {
    const unauth = requireAuth(ctx);
    if (unauth) return unauth;
    try {
      const doc = await loadDoc(ctx, meeting_key);
      const issues = (doc.issues ?? []) as Issue[];
      const issue: Issue = {
        id: uid(),
        title,
        notes: notes ?? "",
        resolved: false,
        addedBy: added_by ?? ctx.getUserEmail() ?? undefined,
      };
      await saveDoc(ctx, meeting_key, { ...doc, issues: [...issues, issue] });
      return json({ added: issue, meeting_key });
    } catch (e) {
      return failure(e instanceof Error ? e.message : String(e));
    }
  },
});
