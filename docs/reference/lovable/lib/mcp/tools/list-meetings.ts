import { defineTool } from "@lovable.dev/mcp-js";
import { MEETINGS } from "@/lib/access";

export default defineTool({
  name: "list_meetings",
  title: "List meetings",
  description:
    "List the L10 meetings in the hub with their key, team, cadence and roster. Use the key with the other tools.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: () => ({
    content: [
      {
        type: "text",
        text: JSON.stringify(
          MEETINGS.map((m) => ({
            key: m.key,
            name: m.name,
            team: m.team,
            cadence: m.cadence,
            description: m.description,
            members: m.members,
          })),
          null,
          2,
        ),
      },
    ],
  }),
});
