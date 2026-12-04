import "server-only";

import { questionLogUserFilter } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { toRpcArgs, type QuestionLogEntry } from "./question-log";

/**
 * Saves one question to the team's question log, as the signed-in person (the database fills in who asked).
 * Never throws: a failed save must not affect the answer. Logs only the error code, never the question.
 */
export async function saveQuestion(entry: QuestionLogEntry): Promise<void> {
  const config = supabaseConfig(process.env);
  if (!config) return; // no database in this environment (previews, tests)
  try {
    const supabase = await createRequestClient(config);
    const { error } = await supabase.rpc("assistant_log_question", toRpcArgs(entry));
    if (error) console.error("[assistant] question log not saved", JSON.stringify({ code: error.code ?? null }));
  } catch (e) {
    console.error("[assistant] question log not saved", JSON.stringify({ name: e instanceof Error ? e.name : "unknown" }));
  }
}

export interface LoggedQuestion {
  id: number;
  asked_at: string;
  asked_by: string;
  question: string;
  attachments: string[];
  answer: string | null;
  outcome: "answered" | "error" | "stopped";
  error: string | null;
  deep: boolean;
  page: string | null;
  regenerated: boolean;
  seconds: number | null;
}

export const QUESTIONS_PAGE_SIZE = 50;

/**
 * The newest questions (older than `before` when paging), read as the signed-in person.
 * Limited people pass their own id, so the list is theirs even before the database policy is applied.
 * Admins and leadership pass no id and still read the team's log. The database enforces the same split.
 */
export async function listQuestions(before: number | null): Promise<{ ok: true; rows: LoggedQuestion[] } | { ok: false; reason: "not-configured" | "unavailable" }> {
  const config = supabaseConfig(process.env);
  if (!config) return { ok: false, reason: "not-configured" };
  const supabase = await createRequestClient(config);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "unavailable" };
  const { data: roleData, error: roleError } = await supabase.rpc("hub_my_roles");
  const roles = roleError || !Array.isArray(roleData) ? "error" : (roleData as string[]);
  const { data, error } = await supabase.rpc("assistant_list_questions", {
    p_limit: QUESTIONS_PAGE_SIZE,
    p_before: before,
    p_user: questionLogUserFilter(roles, user.id),
  });
  if (error || !Array.isArray(data)) return { ok: false, reason: "unavailable" };
  return { ok: true, rows: data as LoggedQuestion[] };
}
