import { describe, expect, it, vi } from "vitest";
import { fromBridge, listRemoteSubmissions, noteApp, openRemoteFile, receiveRemoteNotify, receiveSubmittersRequest, remoteConfig, reviewKey, reviewRemoteSubmission, type FetchLike } from "./remote";

/**
 * Madeline, 7 Dec 2026: "Paulyne, when AI submissions happen on bubbles or sunny, its not showing on my leadership hub.
 * can you ensure these are all connected?" Invented names only.
 */
const KEY = "review-key-0123456789abcdefghij";
const ENV = { AI_TRAINING_REVIEW_KEY: KEY, AI_TRAINING_SUNNY_URL: "https://sunny.example.test/", AI_TRAINING_BUBBLES_URL: "https://bubbles.example.test" };
const ID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const REVIEWER = { email: "reviewer@example.test", name: "Robin Reviewer" };

const row = (over: Record<string, unknown> = {}) => ({
  id: ID,
  lessonId: null,
  lessonTitle: "Lesson 21: Prompts",
  lessonUrl: "https://sunny.example.test/ai-training/prompts",
  userName: "Dana Whitlock",
  title: "Lesson 21",
  body: "My work",
  linkUrl: null,
  files: [{ name: "Lesson 21.pdf", path: "u/abc-Lesson_21.pdf", size: 1200 }],
  status: "pending",
  feedback: "",
  reviewedByName: null,
  reviewedAt: null,
  createdAt: "2026-12-07T15:00:00Z",
  ...over,
});

function fakeFetch(answers: Record<string, { status?: number; body?: unknown } | "down">) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f: FetchLike = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const host = new URL(url).host.split(".")[0];
    const a = answers[host];
    if (!a || a === "down") throw new Error("connection refused");
    return { ok: (a.status ?? 200) < 300, status: a.status ?? 200, json: async () => a.body };
  });
  return { f, calls };
}

describe("the shared review key and the apps' addresses", () => {
  it("is off without a long enough key, or with the lesson sync key reused", () => {
    expect(reviewKey({})).toBeNull();
    expect(reviewKey({ AI_TRAINING_REVIEW_KEY: "short" })).toBeNull();
    expect(reviewKey({ AI_TRAINING_REVIEW_KEY: KEY, AI_TRAINING_SYNC_KEY: KEY })).toBeNull();
    expect(reviewKey({ AI_TRAINING_REVIEW_KEY: KEY })).toBe(KEY);
  });

  it("reads only https addresses (http for localhost), without the trailing slash", () => {
    expect(remoteConfig(ENV)?.apps).toEqual([
      { app: "sunny", url: "https://sunny.example.test" },
      { app: "bubbles", url: "https://bubbles.example.test" },
    ]);
    expect(remoteConfig({ ...ENV, AI_TRAINING_SUNNY_URL: "http://sunny.example.test", AI_TRAINING_BUBBLES_URL: "" })).toBeNull();
    expect(remoteConfig({ AI_TRAINING_REVIEW_KEY: KEY, AI_TRAINING_SUNNY_URL: "http://localhost:3000" })?.apps).toEqual([{ app: "sunny", url: "http://localhost:3000" }]);
    expect(remoteConfig({ AI_TRAINING_SUNNY_URL: "https://sunny.example.test" })).toBeNull();
  });
});

describe("Manage training lists Ask Sunny's and Ask Bubbles' work", () => {
  it("asks each app with the key and the reviewer, and marks each submission with its app", async () => {
    const { f, calls } = fakeFetch({ sunny: { body: { app: "Ask Sunny", submissions: [row()] } }, bubbles: { body: { app: "Ask Bubbles", submissions: [row({ userName: "Ellis Marsh" })] } } });
    const r = await listRemoteSubmissions(remoteConfig(ENV), REVIEWER, "pending", f);
    expect(r.problems).toEqual([]);
    expect(r.submissions.map((s) => [s.source, s.userName])).toEqual([["sunny", "Dana Whitlock"], ["bubbles", "Ellis Marsh"]]);
    expect(r.submissions[0]).toMatchObject({ lessonTitle: "Lesson 21: Prompts", lessonHref: "https://sunny.example.test/ai-training/prompts", files: [{ name: "Lesson 21.pdf" }] });
    expect(calls[0].url).toBe("https://sunny.example.test/api/ai-training/review-bridge");
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ action: "list", status: "pending", reviewerEmail: "reviewer@example.test", reviewerName: "Robin Reviewer" });
  });

  it("still shows one app's work when the other is down or refuses the reviewer, and says which", async () => {
    const { f } = fakeFetch({ sunny: { body: { submissions: [row()] } }, bubbles: "down" });
    const r = await listRemoteSubmissions(remoteConfig(ENV), REVIEWER, "all", f);
    expect(r.submissions).toHaveLength(1);
    expect(r.problems).toEqual(["Ask Bubbles could not be reached just now. Try again in a minute."]);
    const refused = await listRemoteSubmissions(remoteConfig(ENV), REVIEWER, "all", fakeFetch({ sunny: { status: 403, body: {} }, bubbles: { body: { submissions: [] } } }).f);
    expect(refused.problems).toEqual(["You are not on Ask Sunny's AI Training editor list, so its submissions cannot be shown or reviewed here."]);
  });

  it("drops rows it cannot read, and links that are not https", () => {
    expect(fromBridge("sunny", row({ id: "nope" }))).toBeNull();
    expect(fromBridge("sunny", row({ status: "deleted" }))).toBeNull();
    expect(fromBridge("sunny", row({ lessonUrl: "javascript:alert(1)", linkUrl: "javascript:alert(1)" }))).toMatchObject({ lessonHref: null, linkUrl: null });
  });

  it("asks nobody when the bridge is off", async () => {
    const { f } = fakeFetch({});
    expect(await listRemoteSubmissions(null, REVIEWER, "all", f)).toEqual({ submissions: [], problems: [] });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("reviewing from the Hub saves in the app the work was submitted in", () => {
  it("sends the review with the Hub reviewer's name", async () => {
    const { f, calls } = fakeFetch({ sunny: { body: { ok: true } } });
    const r = await reviewRemoteSubmission(remoteConfig(ENV), REVIEWER, { app: "sunny", id: ID, status: "approved", feedback: "Great work" }, f);
    expect(r).toEqual({ ok: true, value: true });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ action: "review", id: ID, status: "approved", feedback: "Great work", reviewerName: "Robin Reviewer", reviewerEmail: "reviewer@example.test" });
    const gone = await reviewRemoteSubmission(remoteConfig(ENV), REVIEWER, { app: "sunny", id: ID, status: "approved", feedback: "" }, fakeFetch({ sunny: { status: 404, body: {} } }).f);
    expect(gone).toMatchObject({ ok: false, message: expect.stringContaining("Ask Sunny did not find that") });
  });

  it("opens a file through the app's one-hour link, https only", async () => {
    const { f, calls } = fakeFetch({ bubbles: { body: { url: "https://storage.example.test/signed" } } });
    expect(await openRemoteFile(remoteConfig(ENV), REVIEWER, { app: "bubbles", submissionId: ID, path: "u/abc-a.pdf" }, f)).toEqual({ ok: true, value: "https://storage.example.test/signed" });
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ action: "open_file", submissionId: ID, path: "u/abc-a.pdf" });
    expect(await openRemoteFile(remoteConfig(ENV), REVIEWER, { app: "bubbles", submissionId: ID, path: "x" }, fakeFetch({ bubbles: { body: { url: "http://x" } } }).f)).toMatchObject({ ok: false });
  });
});

describe("/api/ai-training/notify: work submitted in Ask Sunny or Ask Bubbles rings the Hub's bell", () => {
  const req = (body: unknown, auth = `Bearer ${KEY}`) => ({ headers: new Headers({ authorization: auth }), text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
  const good = { app: "sunny", submissionId: ID.toUpperCase(), submitterName: "Dana Whitlock", lessonTitle: "Lesson 21: Prompts" };

  it("rings it for a notice with the key", async () => {
    const store = vi.fn(async () => true);
    expect(await receiveRemoteNotify(req(good), { key: KEY, store })).toEqual({ status: 200, body: { ok: true } });
    expect(store).toHaveBeenCalledWith({ app: "sunny", submissionId: ID, submitterName: "Dana Whitlock", lessonTitle: "Lesson 21: Prompts" });
  });

  it("is not there without the key set, and refuses a wrong key or a bad notice before touching the database", async () => {
    const store = vi.fn(async () => true);
    expect((await receiveRemoteNotify(req(good), { key: null, store })).status).toBe(404);
    expect((await receiveRemoteNotify(req(good, "Bearer wrong"), { key: KEY, store })).status).toBe(401);
    expect((await receiveRemoteNotify(req(good, ""), { key: KEY, store })).status).toBe(401);
    expect((await receiveRemoteNotify(req("{"), { key: KEY, store })).status).toBe(400);
    expect((await receiveRemoteNotify(req({ ...good, app: "elsewhere" }), { key: KEY, store })).status).toBe(400);
    expect((await receiveRemoteNotify(req({ ...good, submissionId: "x" }), { key: KEY, store })).status).toBe(400);
    expect((await receiveRemoteNotify(req("x".repeat(20_000)), { key: KEY, store })).status).toBe(413);
    expect(store).not.toHaveBeenCalled();
  });

  it("says so when the database did not take it", async () => {
    expect((await receiveRemoteNotify(req(good), { key: KEY, store: async () => false })).status).toBe(500);
    expect((await receiveRemoteNotify(req(good), { key: KEY, store: async () => Promise.reject(new Error("down")) })).status).toBe(500);
  });

  it("knows which app a bell note is about", () => {
    expect(noteApp(`sunny:${ID}`)).toBe("sunny");
    expect(noteApp(`bubbles:${ID}`)).toBe("bubbles");
    expect(noteApp(ID)).toBeNull();
  });
});

/*
 * Pau, 15 Dec 2026, on AI Training -> Assignments in Ask Sunny / Ask Bubbles: "canu make sure this syncs to those who
 * actually submitted" / "and if approved make sure it also syncs here" / "in all apps" / "bubble suny  and leadership".
 * Work sent in the Hub counts on those trackers: they ask the Hub who submitted.
 */
describe("/api/ai-training/submitters: who submitted in the Hub, for the Assignments trackers", () => {
  const req = (body: unknown, auth = `Bearer ${KEY}`) => ({ headers: new Headers({ authorization: auth }), text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });

  it("answers names, statuses and times with the key", async () => {
    const load = vi.fn(async () => [
      { userName: "Dana Whitlock", status: "approved", createdAt: "2026-12-04T15:00:00Z", userEmail: "never@example.test" },
      { userName: "", status: "approved", createdAt: "2026-12-04T15:00:00Z" },
      { userName: "Robin Vale", status: "odd", createdAt: "2026-12-05T15:00:00Z" },
    ]);
    const result = await receiveSubmittersRequest(req({ since: "2026-09-30" }), { key: KEY, load });
    expect(result).toEqual({
      status: 200,
      body: {
        app: "Leadership Hub",
        submitters: [
          { userName: "Dana Whitlock", status: "approved", createdAt: "2026-12-04T15:00:00Z" },
          { userName: "Robin Vale", status: "pending", createdAt: "2026-12-05T15:00:00Z" },
        ],
      },
    });
    expect(load).toHaveBeenCalledWith("2026-09-30");
  });

  // Pau, 28 Dec 2026: marks set in one app never reached the others. The Hub's roster goes to all of them.
  it("sends the Hub's roster, and submission ids; leaves the roster out while the database has none", async () => {
    const roster = { people: [], marks: [{ personId: "p", period: { month: "2026-12", half: 0 as const }, state: "done" as const }], periods: [] };
    const id = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
    const load = async () => [{ id, userName: "Dana Whitlock", status: "approved", createdAt: "2026-12-04T15:00:00Z" }];
    const result = await receiveSubmittersRequest(req({ since: "2026-09-30" }), { key: KEY, load, roster: async () => roster });
    expect(result.body).toMatchObject({ roster, submitters: [{ id, userName: "Dana Whitlock" }] });
    expect((await receiveSubmittersRequest(req({ since: "2026-09-30" }), { key: KEY, load, roster: async () => null })).body).not.toHaveProperty("roster");
    vi.spyOn(console, "error").mockImplementation(() => {});
    // A failed read is an error, never "no roster": the other apps would fall back to their own old marks.
    expect((await receiveSubmittersRequest(req({ since: "2026-09-30" }), { key: KEY, load, roster: () => Promise.reject(new Error("down")) })).status).toBe(500);
  });

  it("is not there without the key set, and refuses a wrong key or a bad day before touching the database", async () => {
    const load = vi.fn(async () => []);
    expect((await receiveSubmittersRequest(req({ since: "2026-09-30" }), { key: null, load })).status).toBe(404);
    expect((await receiveSubmittersRequest(req({ since: "2026-09-30" }, "Bearer wrong"), { key: KEY, load })).status).toBe(401);
    expect((await receiveSubmittersRequest(req("{"), { key: KEY, load })).status).toBe(400);
    expect((await receiveSubmittersRequest(req({ since: "yesterday" }), { key: KEY, load })).status).toBe(400);
    expect(load).not.toHaveBeenCalled();
  });

  it("says so when the database cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await receiveSubmittersRequest(req({ since: "2026-09-30" }), { key: KEY, load: () => Promise.reject(new Error("down")) })).status).toBe(500);
  });
});

/*
 * Pau, 15 Dec 2026, on the Assignments grid: "add it" (to the Hub). The Hub's grid reads who submitted in Ask Sunny and
 * Ask Bubbles through their review bridges ("submitters"): names, statuses and times only.
 */
describe("who submitted in Ask Sunny and Ask Bubbles, for the Hub's Assignments grid", () => {
  const REVIEWER = { email: "reviewer@example.test", name: "Robin Reviewer" };
  const ENV = { AI_TRAINING_REVIEW_KEY: "k".repeat(30), AI_TRAINING_SUNNY_URL: "https://sunny.example.test", AI_TRAINING_BUBBLES_URL: "https://bubbles.example.test" };

  it("reads both apps, and names one that could not be read", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const f: FetchLike = async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      if (url.includes("bubbles")) return { ok: false, status: 400, json: async () => ({ error: "unknown action" }) };
      return { ok: true, status: 200, json: async () => ({ submitters: [{ userName: "Dana Whitlock", status: "approved", createdAt: "2026-12-04T15:00:00Z" }, { userName: "", status: "approved", createdAt: "x" }] }) };
    };
    const { listRemoteSubmitters } = await import("./remote");
    const result = await listRemoteSubmitters(remoteConfig(ENV), REVIEWER, "2026-09-30", f);
    expect(result).toEqual({ rows: [{ userName: "Dana Whitlock", status: "approved", createdAt: "2026-12-04T15:00:00Z", app: "Ask Sunny" }], unreachable: ["Ask Bubbles"] });
    expect(calls[0]).toMatchObject({ url: "https://sunny.example.test/api/ai-training/review-bridge", body: { action: "submitters", since: "2026-09-30" } });
  });

  it("reads nothing when the apps are not connected", async () => {
    const { listRemoteSubmitters } = await import("./remote");
    expect(await listRemoteSubmitters(null, REVIEWER, "2026-09-30")).toEqual({ rows: [], unreachable: [] });
  });
});
