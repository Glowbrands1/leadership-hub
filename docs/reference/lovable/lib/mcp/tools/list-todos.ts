import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { failure, json, loadDoc, meetingKeySchema, requireAuth } from "../state";

interface Todo { id: string; text: string; owner: string; due: string; dueDate?: string; done: boolean }

export default defineTool({
  name: "list_todos",
  title: "List to-dos",
  description: "List a meeting's to-dos with owner, due date and completion state.",
  inputSchema: {
    meeting_key: meetingKeySchema,
    include_done: z.boolean().optional().describe("Include completed to-dos."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ meeting_key, include_done }, ctx) => {
    const unauth = requireAuth(ctx);
    if (unauth) return unauth;
    try {
      const doc = await loadDoc(ctx, meeting_key);
      const todos = ((doc.todos ?? []) as Todo[]).filter((t) => include_done || !t.done);
      return json({
        meeting_key,
        todos: todos.map((t) => ({
          id: t.id,
          text: t.text,
          owner: t.owner,
          due: t.dueDate ?? t.due ?? null,
          done: t.done,
        })),
      });
    } catch (e) {
      return failure(e instanceof Error ? e.message : String(e));
    }
  },
});
