import { auth, defineMcp } from "@lovable.dev/mcp-js";
import listMeetings from "./tools/list-meetings";
import getScorecard from "./tools/get-scorecard";
import listRocks from "./tools/list-rocks";
import listIssues from "./tools/list-issues";
import addIssue from "./tools/add-issue";
import listTodos from "./tools/list-todos";
import addTodo from "./tools/add-todo";
import listRecaps from "./tools/list-recaps";

const projectRef = import.meta.env['VITE_SUPABASE_PROJECT_ID'] ?? "project-ref-unset";

export default defineMcp({
  name: "jba-l10-meeting-hub",
  title: "JBA L10 Meeting Hub",
  version: "0.1.0",
  instructions:
    "Tools for the JBA L10 Meeting Hub (EOS/Traction). Start with `list_meetings` to get a meeting key, then read the scorecard, rocks, issues, to-dos, or past recaps, and add issues or to-dos for the team.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [listMeetings, getScorecard, listRocks, listIssues, addIssue, listTodos, addTodo, listRecaps],
});
