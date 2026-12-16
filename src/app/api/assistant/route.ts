import { anthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import { convertToModelMessages, isStepCount, streamText, type SystemModelMessage, type UIMessage } from "ai";
import { LOCATIONS } from "@/lib/data/locations";
import { MAX_FILES_PER_MESSAGE, MAX_FILE_BYTES, MAX_OUTPUT_TOKENS, MAX_STEPS, RATE_LIMIT, THINKING, WEB_TOOLS, effortFor, estimateCost, resolveModel } from "@/lib/assistant/config";
import { rateLimit } from "@/lib/assistant/ratelimit";
import { withoutDroppedFiles } from "@/lib/assistant/storage";
import { resolveAttachment } from "@/lib/assistant/attachment-types";
import { AttachmentReadError, filesAsText } from "@/lib/assistant/file-text.server";
import { buildSystemPrompt, centralMinutes, centralToday } from "@/lib/assistant/system";
import { describeAssistantError } from "@/lib/assistant/errors";
import { answerText, lastQuestion, type QuestionLogEntry } from "@/lib/assistant/question-log";
import { saveQuestion } from "@/lib/assistant/question-log.server";
import { after } from "next/server";
import { makeReportingTool } from "@/lib/assistant/reporting-tool";
import { appLoaders } from "@/lib/assistant/app-loaders.server";
import { makeAppTools } from "@/lib/assistant/app-tools";
import { makeLeaseBookTool } from "@/lib/assistant/lease-book-tool";
import { loadLeaseBook } from "@/lib/leases/book.server";
import { makeGoogleReviewsTool } from "@/lib/assistant/google-reviews-tool";
import { loadAppReviews } from "@/lib/partner/app-reviews.server";
import { loadBubblesStorePerformance } from "@/lib/partner/app-reports.server";
import { makeBubblesReportsTool } from "@/lib/assistant/bubbles-reports-tool";
import { viewerMayReadFigures } from "@/lib/figures/data.server";
import { loadReporting } from "@/lib/reporting/data.server";
import { z } from "zod";
import { hubAuthEnabled } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

// Node.js is the default runtime (the `runtime` segment option is not allowed with Cache Components).
// Deep think answers take 45 to 90 s in testing, so 60 s cut the longest ones off; 300 s is allowed on every Vercel plan.
export const maxDuration = 300;

interface RequestBody {
  messages?: UIMessage[];
  deep?: boolean;
  pathname?: string;
  location?: string;
  sessionId?: string;
  trigger?: string;
}

function json(status: number, body: Record<string, unknown>, headers?: HeadersInit) {
  return Response.json(body, { status, headers });
}

/** Only ever trust our own route names and known location ids from the client. */
function cleanContext(body: RequestBody) {
  const pathname = typeof body.pathname === "string" && /^\/[a-z0-9\-/]{0,60}$/.test(body.pathname) ? body.pathname : "/";
  const location = LOCATIONS.find((l) => l.id === body.location)?.name;
  return { pathname, location };
}

/**
 * Attachment guard: images, PDFs, Word (.docx), Excel (.xlsx), CSV and text/Markdown; old .doc/.xls are refused with how to
 * re-save them. ≤10 MB and ≤5 per message (data URLs carry base64).
 */
function attachmentProblem(messages: UIMessage[]): string | undefined {
  for (const m of messages) {
    if (m.role !== "user") continue;
    const files = m.parts.filter((p) => p.type === "file");
    if (files.length > MAX_FILES_PER_MESSAGE) return `Attach at most ${MAX_FILES_PER_MESSAGE} files per message.`;
    for (const f of files) {
      if (f.type !== "file") continue;
      const type = resolveAttachment(f.filename || "attachment", f.mediaType);
      if (!type.ok) return type.problem;
      // Only inline data URLs: a remote URL would make the server or model provider fetch an address the client chose.
      if (!f.url.startsWith("data:")) return "Attachments must be uploaded from your device.";
      if ((f.url.length * 3) / 4 > MAX_FILE_BYTES * 1.02) return "Each file must be 10 MB or smaller.";
    }
  }
}

type Caller = "ok" | "unconfigured" | "signed_out" | "no_role" | "error";

/**
 * Who is asking, checked here as the voice routes check it (src/app/api/voice/route.ts), not left to src/proxy.ts: a
 * person signed in to the Hub (confirmed with Supabase Auth) with an active role from hub_my_roles. A deployment without
 * Hub sign-in (sample, encrypted or private-file Salon Details) is "unconfigured": the assistant is not offered there,
 * exactly as the mic is not, so nobody who finds the URL can spend the API key.
 */
async function caller(): Promise<Caller> {
  const config = supabaseConfig(process.env);
  if (!hubAuthEnabled(process.env) || !config) return "unconfigured";
  try {
    const client = await createRequestClient(config);
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return "signed_out";
    const { data, error } = await client.rpc("hub_my_roles");
    const roles = z.array(z.string()).safeParse(data);
    if (error || !roles.success) return "error";
    return roles.data.length > 0 ? "ok" : "no_role";
  } catch {
    return "error";
  }
}

const CALLER_REFUSAL: Record<Exclude<Caller, "ok">, [number, string, string]> = {
  unconfigured: [404, "not_available", "The Leadership Assistant isn't available on this deployment."],
  signed_out: [401, "not_signed_in", "Sign in to the Leadership Hub to use the assistant."],
  no_role: [403, "no_access", "Your account doesn't have access to the Leadership Hub yet."],
  error: [503, "unavailable", "The assistant could not check your access just now. Please try again in a minute."],
};

export async function POST(req: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const gatewayKey = process.env.AI_GATEWAY_API_KEY;
  if (!apiKey && !gatewayKey) {
    return json(503, { error: "not_configured", message: "The Leadership Assistant isn't configured for this deployment yet." });
  }
  const who = await caller();
  if (who !== "ok") {
    const [status, error, message] = CALLER_REFUSAL[who];
    return json(status, { error, message }, { "Cache-Control": "no-store" });
  }

  let body: RequestBody;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "bad_request", message: "Invalid request." });
  }
  // A chat reopened from history has its attachments' bytes dropped: those parts become a note, not a refused message.
  const messages = (Array.isArray(body.messages) ? body.messages : []).map((m) => (m && Array.isArray(m.parts) ? withoutDroppedFiles(m) : m));
  if (messages.length === 0 || messages.length > 60) return json(400, { error: "bad_request", message: "Invalid conversation." });
  const problem = attachmentProblem(messages);
  if (problem) return json(413, { error: "attachment", message: problem });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  // Keyed on the caller's address only: a client-chosen session id would let anyone reset their own limit.
  const limit = rateLimit(ip, RATE_LIMIT);
  if (!limit.ok) {
    return json(429, { error: "rate_limited", message: `Too many messages. Try again in ${limit.retryAfterSec}s.` }, { "Retry-After": String(limit.retryAfterSec) });
  }

  // Word, Excel, CSV and text files reach the model as text (Claude reads images and PDFs itself).
  let modelMessages: UIMessage[];
  try {
    modelMessages = await filesAsText(messages);
  } catch (error) {
    if (error instanceof AttachmentReadError) return json(422, { error: "attachment", message: error.message });
    throw error;
  }

  const deep = body.deep === true;
  const modelId = resolveModel(deep);
  const { pathname, location } = cleanContext(body);
  const date = centralToday(); // the business runs on Central time; UTC would say "tomorrow" every evening

  // Team question log (app.assistant_questions): every question is saved once its outcome is known, as the person who
  // asked. Saved after the response so it never slows the answer; a failed save never affects it.
  const started = Date.now();
  const asked = lastQuestion(messages);
  let endedAt: number | undefined;
  let settle: (o: Pick<QuestionLogEntry, "answer" | "outcome" | "error">) => void = () => {};
  const outcome = new Promise<Pick<QuestionLogEntry, "answer" | "outcome" | "error">>((resolve) => {
    let done = false;
    settle = (o) => {
      if (done) return;
      done = true;
      endedAt = Date.now();
      resolve(o);
    };
  });
  after(async () => {
    // The stream normally settles first; the timer only covers a request that ended without any callback.
    const o = await Promise.race([outcome, new Promise<null>((r) => setTimeout(() => r(null), 10_000))]);
    await saveQuestion({
      ...asked,
      ...(o ?? { answer: null, outcome: "error", error: "No answer was recorded." }),
      deep,
      model: modelId,
      page: location ? `${pathname} (${location})` : pathname,
      regenerated: body.trigger === "regenerate-message",
      seconds: ((endedAt ?? Date.now()) - started) / 1000,
    });
  });

  // Vercel AI Gateway when its key is set; same providerOptions either way.
  const model = gatewayKey ? `anthropic/${modelId}` : anthropic(modelId);

  const system: SystemModelMessage = {
    role: "system",
    content: buildSystemPrompt({ pathname, location, date, minutes: centralMinutes() }),
    // Cache breakpoint: Anthropic caches tools + system as one prefix, so this covers both.
    providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
  };

  const result = streamText({
    model,
    // AI SDK 7 refuses system messages inside `messages`; the system prompt (with its cache breakpoint) goes in `instructions`.
    instructions: system,
    messages: await convertToModelMessages(modelMessages),
    // Read-only tools over the hub's live data (as the signed-in person) plus Anthropic's server-side web tools. Nothing here can write.
    tools: {
      web_search: anthropic.tools.webSearch_20260318(WEB_TOOLS.webSearch),
      web_fetch: anthropic.tools.webFetch_20260318(WEB_TOOLS.webFetch),
      ...makeAppTools(appLoaders),
      // Real Reporting figures, read as the signed-in person through the Reporting page's own loader (the database decides access).
      getSalonReports: makeReportingTool(loadReporting),
      // The Leases page (the BCS Lease Book): static data every signed-in person already sees on that page.
      getLeaseBook: makeLeaseBookTool(centralToday, async () => (await loadLeaseBook()).book),
      // Google reviews, live from Ask Sunny and Ask Bubbles through each app's signed read (every Hub user sees both brands).
      getGoogleReviews: makeGoogleReviewsTool(loadAppReviews),
      // Buff City Soap's Store Performance, live from Ask Bubbles through its signed read (Hub admins and reporting viewers only).
      getBubblesStorePerformance: makeBubblesReportsTool((input) => loadBubblesStorePerformance(input, { mayRead: viewerMayReadFigures })),
    },
    stopWhen: isStepCount(MAX_STEPS),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    abortSignal: req.signal,
    // The SDK's default logs the whole failed request (conversation included); the stream's onError below logs name and status only.
    onError: () => {},
    providerOptions: {
      anthropic: {
        thinking: THINKING,
        effort: effortFor(deep),
      } satisfies AnthropicLanguageModelOptions,
    },
    onAbort: ({ steps }) => settle({ answer: answerText(steps) || null, outcome: "stopped", error: null }),
    onFinish: ({ totalUsage, steps }) => {
      settle({ answer: answerText(steps), outcome: "answered", error: null });
      const cacheRead = totalUsage.inputTokenDetails?.cacheReadTokens ?? 0;
      const cacheWrite = totalUsage.inputTokenDetails?.cacheWriteTokens ?? 0;
      const counts = {
        inputTokens: totalUsage.inputTokenDetails?.noCacheTokens ?? Math.max(0, (totalUsage.inputTokens ?? 0) - cacheRead - cacheWrite),
        outputTokens: totalUsage.outputTokens ?? 0,
        cacheReadTokens: cacheRead,
        cacheWriteTokens: cacheWrite,
      };
      // Counts only. Never log message content.
      console.info("[assistant] usage", JSON.stringify({ model: modelId, deep, steps: steps.length, ...counts, estUsd: Number(estimateCost(modelId, counts).toFixed(4)) }));
    },
  });

  return result.toUIMessageStreamResponse({
    sendReasoning: true,
    sendSources: true,
    onError: (error) => {
      // Name and HTTP status only: never the request body, which holds the conversation and attachments.
      const e = error as { name?: string; statusCode?: number };
      console.error("[assistant] stream error", JSON.stringify({ name: e?.name ?? "unknown", status: e?.statusCode ?? null, deep }));
      const message = describeAssistantError(error);
      settle({ answer: null, outcome: "error", error: message });
      return message;
    },
  });
}

/**
 * Lets the panel know whether to show the chat or the "not configured" fallback. Returns no secrets. Without Hub sign-in
 * the chat is never answered (see caller()), so the panel shows the offline fallback there, as the mic stays hidden.
 */
export async function GET() {
  const key = Boolean(process.env.ANTHROPIC_API_KEY || process.env.AI_GATEWAY_API_KEY);
  const signIn = hubAuthEnabled(process.env) && supabaseConfig(process.env) !== null;
  return Response.json({ configured: key && signIn }, { headers: { "Cache-Control": "no-store" } });
}
