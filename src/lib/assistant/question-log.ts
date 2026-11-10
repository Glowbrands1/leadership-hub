import type { UIMessage } from "ai";

/** One row for app.assistant_questions (see supabase/migrations/20261128120000_assistant_question_log.sql). */
export interface QuestionLogEntry {
  question: string;
  attachments: string[];
  answer: string | null;
  outcome: "answered" | "error" | "stopped";
  error: string | null;
  deep: boolean;
  model: string;
  page: string;
  regenerated: boolean;
  seconds: number;
}

/** The question being answered: the text and file names of the last user message. */
export function lastQuestion(messages: UIMessage[]): { question: string; attachments: string[] } {
  const user = [...messages].reverse().find((m) => m.role === "user");
  if (!user) return { question: "", attachments: [] };
  const question = user.parts
    .filter((p) => p.type === "text")
    .map((p) => (p as { text: string }).text)
    .join("\n")
    .trim();
  const attachments = user.parts
    .filter((p) => p.type === "file")
    .map((p) => (p as { filename?: string; mediaType?: string }).filename || (p as { mediaType?: string }).mediaType || "file");
  return { question, attachments };
}

/** The visible answer: the text of every step, in order (tool calls and reasoning are not stored). */
export function answerText(steps: readonly { text: string }[]): string {
  return steps
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join("\n\n");
}

/** RPC arguments for public.assistant_log_question. */
export function toRpcArgs(e: QuestionLogEntry) {
  return {
    p_question: e.question || (e.attachments.length ? "(attachment only)" : "(empty)"),
    p_attachments: e.attachments,
    p_answer: e.answer,
    p_outcome: e.outcome,
    p_error: e.error,
    p_deep: e.deep,
    p_model: e.model,
    p_page: e.page,
    p_regenerated: e.regenerated,
    p_seconds: Math.round(e.seconds * 10) / 10,
  };
}
