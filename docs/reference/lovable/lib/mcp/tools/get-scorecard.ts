import { defineTool } from "@lovable.dev/mcp-js";
import { failure, json, loadDoc, meetingKeySchema, requireAuth } from "../state";

interface ScorecardRow {
  metric: string;
  owner: string;
  goal: string;
  weeks: (number | null)[];
}

export default defineTool({
  name: "get_scorecard",
  title: "Get scorecard",
  description:
    "Read a meeting's weekly scorecard: each metric with its owner, goal and the most recent weekly values.",
  inputSchema: { meeting_key: meetingKeySchema },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ meeting_key }, ctx) => {
    const unauth = requireAuth(ctx);
    if (unauth) return unauth;
    try {
      const doc = await loadDoc(ctx, meeting_key);
      const rows = (doc.scorecard ?? []) as ScorecardRow[];
      const weekEndings = doc.weekEndings ?? [];
      return json({
        meeting_key,
        week_endings: weekEndings,
        metrics: rows.map((r) => ({
          metric: r.metric,
          owner: r.owner,
          goal: r.goal,
          weeks: (r.weeks ?? []).map((value, i) => ({ week_ending: weekEndings[i] ?? null, value })),
        })),
      });
    } catch (e) {
      return failure(e instanceof Error ? e.message : String(e));
    }
  },
});
