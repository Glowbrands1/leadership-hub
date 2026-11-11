/**
 * Turns a failure into one plain sentence that says what went wrong and what to do. Used by the API route for errors
 * raised while the answer streams, and by the panel for errors the route returns before streaming (JSON bodies).
 * Never includes message content, file content or secrets.
 */

interface ErrorLike {
  name?: unknown;
  message?: unknown;
  statusCode?: unknown;
  responseBody?: unknown;
}

export const GENERIC_ERROR = "The assistant ran into a problem it couldn't name. Please try again.";

export const FILE_IMAGE =
  "One of the attached images couldn't be read (it may be damaged, very large or saved in an unusual format). The image stays in this chat, so retrying here fails the same way: start a new chat and attach it again as a PNG or JPG screenshot.";
export const FILE_PDF =
  "One of the attached PDFs couldn't be read (it may be password-protected, damaged or over 100 pages). The PDF stays in this chat, so retrying here fails the same way: start a new chat and attach a smaller or unlocked copy.";
export const TOO_LONG = "This conversation (with its attachments) is too long for the assistant to read. Start a new chat and ask again.";
export const BUSY = "The AI service is busy or briefly unavailable (not a problem with your question or files). Wait a minute and try again.";
export const RATE = "The AI service is limiting requests right now. Wait a minute and try again.";
export const TIMEOUT = "The answer took too long and was stopped. Try again, or turn off Deep think for a faster answer.";
export const AUTH = "The assistant's AI service key was refused. Please tell the Hub admin.";
export const PAYLOAD = "The attachments in this chat are too large to send together (about 4 MB in total). Start a new chat and attach fewer or smaller files.";
export const NETWORK = "The assistant couldn't be reached (network problem). Check your connection and try again.";

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** For errors thrown on the server while the answer streams (AI SDK APICallError and friends). */
export function describeAssistantError(error: unknown): string {
  const e = (error ?? {}) as ErrorLike;
  const name = text(e.name);
  const status = typeof e.statusCode === "number" ? e.statusCode : undefined;
  const detail = `${text(e.message)} ${text(e.responseBody)}`.toLowerCase();

  if (name === "AbortError" || name === "TimeoutError" || /timed? ?out|timeout/.test(detail)) return TIMEOUT;
  if (status === 400 || status === 413) {
    if (/image/.test(detail)) return FILE_IMAGE;
    if (/pdf|document/.test(detail)) return FILE_PDF;
    if (/too long|too many tokens|context|maximum.*tokens|request_too_large|too large/.test(detail)) return TOO_LONG;
  }
  if (status === 401 || status === 403) return AUTH;
  if (status === 429) return RATE;
  if (status !== undefined && (status >= 500 || status === 529)) return BUSY;
  if (/overloaded/.test(detail)) return BUSY;
  if (/fetch failed|econnreset|enotfound|socket/.test(detail)) return NETWORK;
  return GENERIC_ERROR;
}

/**
 * For errors the panel receives. The chat transport throws the response body as the message when the route answers
 * before streaming (e.g. `{"error":"rate_limited","message":"Too many messages…"}`); streamed errors arrive as our own sentence.
 */
export function readableError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const trimmed = raw.trim();
  if (!trimmed) return GENERIC_ERROR;
  if (trimmed.startsWith("{")) {
    try {
      const body = JSON.parse(trimmed) as { message?: unknown };
      if (typeof body.message === "string" && body.message.trim()) return body.message.trim();
    } catch {
      /* not JSON: fall through */
    }
    return GENERIC_ERROR;
  }
  if (/failed to fetch|networkerror|load failed/i.test(trimmed)) return NETWORK;
  // Vercel's own error pages (the request never reached the route, or was cut off).
  if (/FUNCTION_INVOCATION_TIMEOUT|504/.test(trimmed)) return TIMEOUT;
  if (/FUNCTION_PAYLOAD_TOO_LARGE|413/.test(trimmed)) return PAYLOAD;
  if (/[<>]/.test(trimmed)) return GENERIC_ERROR;
  if (/^(an error occurred|internal server error)\.?$/i.test(trimmed)) return GENERIC_ERROR;
  // Our own sentences (from describeAssistantError or the route's JSON messages) are short and plain.
  return trimmed.length <= 400 ? trimmed : GENERIC_ERROR;
}
