import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { failure, json, loadDoc, meetingKeySchema, requireAuth, saveDoc, uid } from "../state";

interface Todo { id: string; text: string; owner: string; due: string; dueDate?: string; done: boolean }

export default defineTool({
  name: "add_todo",
  title: "Add to-do",
  description: "Add a to-do (weekly commitment) to a meeting, assigned to a team member.",
  inputSchema: {
    meeting_key: meetingKeySchema,
    text: z.string().trim().min(1).describe("What needs to get done."),
    owner: z.string().trim().min(1).describe("Who owns it, e.g. Marissa."),
    due_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Due date as YYYY-MM-DD."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ meeting_key, text, owner, due_date }, ctx) => {
    const unauth = requireAuth(ctx);
    if (unauth) return unauth;
    try {
      const doc = await loadDoc(ctx, meeting_key);
      const todos = (doc.todos ?? []) as Todo[];
      const todo: Todo = {
        id: uid(),
        text,
        owner,
        due: due_date ?? "Next week",
        dueDate: due_date,
        done: false,
      };
      await saveDoc(ctx, meeting_key, { ...doc, todos: [...todos, todo] });
      return json({ added: todo, meeting_key });
    } catch (e) {
      return failure(e instanceof Error ? e.message : String(e));
    }
  },
});
