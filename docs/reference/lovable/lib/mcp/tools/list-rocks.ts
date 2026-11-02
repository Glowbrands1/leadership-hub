import { defineTool } from "@lovable.dev/mcp-js";
import { failure, json, loadDoc, meetingKeySchema, requireAuth } from "../state";

interface Milestone { text: string; done: boolean; dueDate?: string }
interface Rock {
  id: string;
  title: string;
  owner: string;
  status: string;
  dueDate?: string;
  archived?: boolean;
  milestones?: Milestone[];
}

export default defineTool({
  name: "list_rocks",
  title: "List rocks",
  description: "List the quarterly rocks for a meeting, with owner, status, due date and milestones.",
  inputSchema: { meeting_key: meetingKeySchema },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ meeting_key }, ctx) => {
    const unauth = requireAuth(ctx);
    if (unauth) return unauth;
    try {
      const doc = await loadDoc(ctx, meeting_key);
      const rocks = ((doc.rocks ?? []) as Rock[]).filter((r) => !r.archived);
      return json({
        meeting_key,
        rocks: rocks.map((r) => ({
          id: r.id,
          title: r.title,
          owner: r.owner,
          status: r.status,
          due_date: r.dueDate ?? null,
          milestones: (r.milestones ?? []).map((m) => ({
            text: m.text,
            done: m.done,
            due_date: m.dueDate ?? null,
          })),
        })),
      });
    } catch (e) {
      return failure(e instanceof Error ? e.message : String(e));
    }
  },
});
