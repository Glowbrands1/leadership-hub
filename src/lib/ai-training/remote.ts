import { createHash, timingSafeEqual } from "node:crypto";
import { toSubmissionFiles } from "./files";
import type { SubmissionStatus, TrainingSubmission } from "./types";

/**
 * AI TRAINING WORK SUBMITTED IN ASK SUNNY AND ASK BUBBLES, REVIEWED IN THE HUB.
 *
 * Madeline, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its not showing on my leadership hub. can you
 * ensure these are all connected?"
 *
 * A submission stays stored in the app it was made in (so the person who sent it sees the review there, as before). The
 * Hub reads and reviews it live through that app's review bridge, and that app tells the Hub when work arrives so the
 * Hub's bell rings. One shared key in all three apps, AI_TRAINING_REVIEW_KEY, separate from both sync keys (it opens
 * everyone's submissions, which the sync keys never did):
 *
 *  - Hub -> app: POST <app>/api/ai-training/review-bridge, `Authorization: Bearer <key>`, body
 *    { action: "list" | "review" | "open_file", reviewerEmail, reviewerName, ... }. The app refuses a reviewer who is
 *    not on ITS editor list, and the Hub only calls it for someone the Hub's own database says can edit AI Training.
 *  - app -> Hub: POST <Hub>/api/ai-training/notify, the same key, body { app, submissionId, submitterName, lessonTitle }
 *    (`receiveRemoteNotify`), which rings the bell (public.ai_training_notify_remote, migration 20261229120000).
 *
 * Pure apart from the injected fetch / store, so it is tested without Next or a database.
 */

export const REMOTE_APPS = ["sunny", "bubbles"] as const;
export type RemoteApp = (typeof REMOTE_APPS)[number];
export const REMOTE_APP_NAME: Record<RemoteApp, string> = { sunny: "Ask Sunny", bubbles: "Ask Bubbles" };
export const REVIEW_BRIDGE_PATH = "/api/ai-training/review-bridge";
export const MIN_REVIEW_KEY_LENGTH = 24;
export const MAX_NOTIFY_BYTES = 10_000;
const REMOTE_TIMEOUT_MS = 8_000;

type Env = Record<string, string | undefined>;

export const isRemoteApp = (v: unknown): v is RemoteApp => typeof v === "string" && (REMOTE_APPS as readonly string[]).includes(v);

/** The shared key, or null (everything here is off) when unset, too short, or the same as the lesson sync key. */
export function reviewKey(env: Env): string | null {
  const key = (env.AI_TRAINING_REVIEW_KEY ?? "").trim();
  if (key.length < MIN_REVIEW_KEY_LENGTH) return null;
  return key === (env.AI_TRAINING_SYNC_KEY ?? "").trim() ? null : key;
}

/** An app's base address: https only (http only for localhost), no trailing slash. */
function baseUrl(value: string | undefined): string | null {
  const url = (value ?? "").trim().replace(/\/+$/, "");
  return /^https:\/\/[^\s/]+(\/\S*)?$/.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url) ? url : null;
}

export interface RemoteConfig {
  key: string;
  apps: { app: RemoteApp; url: string }[];
}

/** Which apps the Hub reads: those with an address (AI_TRAINING_SUNNY_URL / AI_TRAINING_BUBBLES_URL), when the key is set. */
export function remoteConfig(env: Env): RemoteConfig | null {
  const key = reviewKey(env);
  if (!key) return null;
  const apps: RemoteConfig["apps"] = [];
  const sunny = baseUrl(env.AI_TRAINING_SUNNY_URL);
  const bubbles = baseUrl(env.AI_TRAINING_BUBBLES_URL);
  if (sunny) apps.push({ app: "sunny", url: sunny });
  if (bubbles) apps.push({ app: "bubbles", url: bubbles });
  return apps.length ? { key, apps } : null;
}

/* ── Hub -> app ─────────────────────────────────────────────────────────── */

export interface Reviewer {
  email: string;
  name: string;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export type RemoteReply<T> = { ok: true; value: T } | { ok: false; status: number; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES: readonly SubmissionStatus[] = ["pending", "approved", "changes_requested"];

/** What a refusal means for the reviewer, in words. */
function refusalMessage(app: RemoteApp, status: number): string {
  const name = REMOTE_APP_NAME[app];
  if (status === 403) return `You are not on ${name}'s AI Training editor list, so its submissions cannot be shown or reviewed here.`;
  if (status === 404) return `${name} did not find that. It may have been removed; reload the page.`;
  if (status === 401) return `${name} did not accept the Hub's review key.`;
  return `${name} could not be reached just now. Try again in a minute.`;
}

async function call<T>(config: RemoteConfig, app: RemoteApp, body: Record<string, unknown>, reviewer: Reviewer, read: (data: unknown) => T | null, fetchImpl: FetchLike): Promise<RemoteReply<T>> {
  const target = config.apps.find((a) => a.app === app);
  if (!target) return { ok: false, status: 404, message: `${REMOTE_APP_NAME[app]} is not connected to the Hub.` };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${target.url}${REVIEW_BRIDGE_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.key}` },
      body: JSON.stringify({ ...body, reviewerEmail: reviewer.email, reviewerName: reviewer.name }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, status: res.status, message: refusalMessage(app, res.status) };
    const value = read(await res.json());
    return value === null ? { ok: false, status: 502, message: refusalMessage(app, 502) } : { ok: true, value };
  } catch {
    return { ok: false, status: 503, message: refusalMessage(app, 503) };
  } finally {
    clearTimeout(timer);
  }
}

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strOrNull = (v: unknown) => (typeof v === "string" && v ? v : null);

/** A submission as an app's bridge sends it, as the Hub's screens show it. Null when it cannot be read. */
export function fromBridge(app: RemoteApp, r: unknown): TrainingSubmission | null {
  if (!r || typeof r !== "object") return null;
  const x = r as Raw;
  if (!UUID.test(str(x.id)) || !STATUSES.includes(x.status as SubmissionStatus)) return null;
  const lessonUrl = strOrNull(x.lessonUrl);
  return {
    id: str(x.id),
    source: app,
    lessonId: strOrNull(x.lessonId),
    lessonTitle: strOrNull(x.lessonTitle),
    // Only an https address of the app itself is linked (the bridge builds it; anything else is dropped).
    lessonHref: lessonUrl && /^https:\/\/\S+$/.test(lessonUrl) ? lessonUrl : null,
    userName: str(x.userName),
    title: str(x.title),
    body: str(x.body),
    linkUrl: strOrNull(x.linkUrl) && /^https?:\/\/\S+$/i.test(str(x.linkUrl)) ? str(x.linkUrl) : null,
    files: toSubmissionFiles(x.files),
    status: x.status as SubmissionStatus,
    feedback: str(x.feedback),
    reviewedByName: strOrNull(x.reviewedByName),
    reviewedAt: strOrNull(x.reviewedAt),
    createdAt: str(x.createdAt),
  };
}

/** Every app's submissions, newest first, and a note for each app that could not be read. Never throws. */
export async function listRemoteSubmissions(
  config: RemoteConfig | null,
  reviewer: Reviewer,
  status: SubmissionStatus | "all",
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<{ submissions: TrainingSubmission[]; problems: string[] }> {
  if (!config) return { submissions: [], problems: [] };
  const replies = await Promise.all(
    config.apps.map(({ app }) =>
      call(config, app, { action: "list", status }, reviewer, (d) => {
        const rows = (d as Raw | null)?.submissions;
        return Array.isArray(rows) ? rows.map((row) => fromBridge(app, row)).filter((s): s is TrainingSubmission => s !== null) : null;
      }, fetchImpl),
    ),
  );
  const submissions: TrainingSubmission[] = [];
  const problems: string[] = [];
  for (const reply of replies) {
    if (reply.ok) submissions.push(...reply.value);
    else problems.push(reply.message);
  }
  return { submissions, problems };
}

/** One row of who sent AI Training work, as an app's review bridge tells it ("submitters"): never the work or an email. */
export interface RemoteSubmitter {
  /** The submission's id, from an app new enough to send it. */
  id?: string;
  userName: string;
  status: SubmissionStatus;
  createdAt: string;
  /** "Ask Sunny" / "Ask Bubbles". */
  app: string;
}

/** Reads one "submitters" answer; null when it cannot be read. */
export function readSubmitters(data: unknown, app: string): RemoteSubmitter[] | null {
  const rows = (data as Raw | null)?.submitters;
  if (!Array.isArray(rows)) return null;
  return rows.slice(0, 2000).flatMap((raw) => {
    const r = (raw ?? {}) as Raw;
    const userName = str(r.userName).trim().slice(0, 200);
    const createdAt = str(r.createdAt);
    if (!userName || Number.isNaN(Date.parse(createdAt))) return [];
    const status = STATUSES.includes(r.status as SubmissionStatus) ? (r.status as SubmissionStatus) : "pending";
    return [{ ...(UUID.test(str(r.id)) ? { id: str(r.id).toLowerCase() } : {}), userName, status, createdAt, app }];
  });
}

/**
 * Who sent AI Training work in Ask Sunny and Ask Bubbles since a day, for the Hub's Assignments grid (Pau, 15 Dec 2026:
 * "add it"); each app that could not be read is named in `unreachable`.
 */
export async function listRemoteSubmitters(
  config: RemoteConfig | null,
  reviewer: Reviewer,
  since: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<{ rows: RemoteSubmitter[]; unreachable: string[] }> {
  if (!config) return { rows: [], unreachable: [] };
  const replies = await Promise.all(
    config.apps.map(async ({ app }) => ({ app, reply: await call(config, app, { action: "submitters", since }, reviewer, (d) => readSubmitters(d, REMOTE_APP_NAME[app]), fetchImpl) })),
  );
  return {
    rows: replies.flatMap(({ reply }) => (reply.ok ? reply.value : [])),
    unreachable: replies.filter(({ reply }) => !reply.ok).map(({ app }) => REMOTE_APP_NAME[app]),
  };
}

/** Saves a review in the app the submission was made in, under the Hub reviewer's name. */
export async function reviewRemoteSubmission(
  config: RemoteConfig | null,
  reviewer: Reviewer,
  input: { app: RemoteApp; id: string; status: SubmissionStatus; feedback: string },
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<RemoteReply<true>> {
  if (!config) return { ok: false, status: 404, message: `${REMOTE_APP_NAME[input.app]} is not connected to the Hub.` };
  return call(config, input.app, { action: "review", id: input.id, status: input.status, feedback: input.feedback, reviewerName: reviewer.name }, reviewer, (d) => ((d as Raw | null)?.ok === true ? true : null), fetchImpl);
}

/** A one-hour link to a file on a submission in that app. */
export async function openRemoteFile(
  config: RemoteConfig | null,
  reviewer: Reviewer,
  input: { app: RemoteApp; submissionId: string; path: string },
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<RemoteReply<string>> {
  if (!config) return { ok: false, status: 404, message: `${REMOTE_APP_NAME[input.app]} is not connected to the Hub.` };
  return call(config, input.app, { action: "open_file", submissionId: input.submissionId, path: input.path }, reviewer, (d) => {
    const url = (d as Raw | null)?.url;
    return typeof url === "string" && /^https:\/\/\S+$/.test(url) ? url : null;
  }, fetchImpl);
}

/* ── app -> Hub: "work arrived, ring the bell" ─────────────────────────── */

export interface NotifyInput {
  app: RemoteApp;
  submissionId: string;
  submitterName: string;
  lessonTitle: string;
}

export interface NotifyDeps {
  /** reviewKey(env), and whether the Hub can reach its database; null answers 404. */
  key: string | null;
  /** public.ai_training_notify_remote, as the service role. */
  store: (input: NotifyInput) => Promise<boolean>;
}

export type NotifyResult = { status: 200; body: { ok: true } } | { status: 400 | 401 | 404 | 413 | 500; body: { error: string } };

const digest = (value: string) => createHash("sha256").update(value).digest();

function keyMatches(headers: Headers, key: string): boolean {
  const presented = /^Bearer\s+(.+)$/i.exec(headers.get("authorization") ?? "")?.[1]?.trim() ?? "";
  // Comparing fixed-length digests keeps the comparison constant-time whatever was presented.
  return presented.length > 0 && timingSafeEqual(digest(presented), digest(key));
}

const refuse = (status: 400 | 401 | 404 | 413 | 500, error: string): NotifyResult => ({ status, body: { error } });

export async function receiveRemoteNotify(req: { headers: Headers; text(): Promise<string> }, deps: NotifyDeps): Promise<NotifyResult> {
  if (!deps.key) return refuse(404, "not found");
  if (!keyMatches(req.headers, deps.key)) return refuse(401, "the review key was not accepted");
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_NOTIFY_BYTES) return refuse(413, "the notice is too large");
  let p: Raw;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return refuse(400, "the notice could not be read");
    p = parsed as Raw;
  } catch {
    return refuse(400, "the notice could not be read");
  }
  if (!isRemoteApp(p.app)) return refuse(400, "unknown app");
  if (!UUID.test(str(p.submissionId))) return refuse(400, "unknown submission");
  const input: NotifyInput = {
    app: p.app,
    submissionId: str(p.submissionId).toLowerCase(),
    submitterName: str(p.submitterName).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 80),
    lessonTitle: str(p.lessonTitle).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 140),
  };
  try {
    return (await deps.store(input)) ? { status: 200, body: { ok: true } } : refuse(500, "the notice could not be saved");
  } catch {
    return refuse(500, "the notice could not be saved");
  }
}

/** The app a bell note is about, from its item id ("sunny:<id>" / "bubbles:<id>"); null for a Hub submission. */
export function noteApp(itemId: string | undefined): RemoteApp | null {
  const prefix = (itemId ?? "").split(":")[0];
  return isRemoteApp(prefix) && (itemId ?? "").includes(":") ? prefix : null;
}

/* ── Who submitted, for the Assignments trackers in Ask Sunny / Ask Bubbles ─────────────────────────────────────── */

/**
 * Pau, 15 Dec 2026, on AI Training -> Assignments: "make sure this syncs to those who actually submitted ... and if
 * approved make sure it also syncs here ... in all apps ... bubble suny and leadership". Ask Sunny and Ask Bubbles keep
 * the tracker; work sent in the Hub must count there too. They POST /api/ai-training/submitters with the shared review
 * key and { since: "YYYY-MM-DD" } and get { submitters: [{ id, userName, status, createdAt }], roster }: never the work, an
 * email or a user id.
 */
export interface SubmittersDeps {
  /** reviewKey(env), and whether the Hub can reach its database; null answers 404. */
  key: string | null;
  /** public.ai_training_submitters, as the service role. */
  load: (since: string) => Promise<unknown[]>;
  /**
   * The Hub's roster, marks and chosen periods, which the other apps' trackers show instead of their own (Pau, 28 Dec
   * 2026: marks set in one app never reached the others); null while the database does not have it yet.
   */
  roster?: () => Promise<HubRoster | null>;
}

/** The tracker's own rows as the other apps read them: names, dates and marks, never an email. */
export interface HubRoster {
  people: { id: string; name: string; group: string | null; startDate: string | null; sortOrder: number | null }[];
  marks: { personId: string; month: string; half: 0 | 1; state: "done" | "extended" }[];
  periods: { submissionId: string; month: string; half: 0 | 1 }[];
}

export type SubmittersResult =
  | { status: 200; body: { app: string; submitters: { id?: string; userName: string; status: SubmissionStatus; createdAt: string }[]; roster?: HubRoster } }
  | { status: 400 | 401 | 404 | 413 | 500; body: { error: string } };

const SINCE = /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const SUBMISSION_STATUSES: readonly SubmissionStatus[] = ["pending", "approved", "changes_requested"];

export async function receiveSubmittersRequest(req: { headers: Headers; text(): Promise<string> }, deps: SubmittersDeps): Promise<SubmittersResult> {
  const no = (status: 400 | 401 | 404 | 413 | 500, error: string): SubmittersResult => ({ status, body: { error } });
  if (!deps.key) return no(404, "not found");
  if (!keyMatches(req.headers, deps.key)) return no(401, "the review key was not accepted");
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_NOTIFY_BYTES) return no(413, "the request is too large");
  let since = "";
  try {
    since = str((JSON.parse(text) as Raw | null)?.since);
  } catch {
    return no(400, "the request could not be read");
  }
  if (!SINCE.test(since)) return no(400, "since must be a day (YYYY-MM-DD)");
  try {
    const [rows, roster] = await Promise.all([deps.load(since), deps.roster?.() ?? null]);
    const submitters = rows.flatMap((raw) => {
      const r = (raw ?? {}) as Raw;
      const userName = str(r.userName).trim();
      const createdAt = str(r.createdAt);
      if (!userName || !createdAt) return [];
      const status = SUBMISSION_STATUSES.includes(r.status as SubmissionStatus) ? (r.status as SubmissionStatus) : "pending";
      return [{ ...(UUID.test(str(r.id)) ? { id: str(r.id) } : {}), userName, status, createdAt }];
    });
    return { status: 200, body: { app: "Leadership Hub", submitters, ...(roster ? { roster } : {}) } };
  } catch (error) {
    console.error("[ai-training] who submitted could not be read for Ask Sunny / Ask Bubbles:", error);
    return no(500, "who submitted could not be read just now");
  }
}
