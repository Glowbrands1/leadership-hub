// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { MAX_SYNC_BYTES, receiveSync, syncReceiveConfig, type ReceiveDeps } from "./sync-receive";

/**
 * The Hub's receiver for AI Training published from Ask Sunny / Ask Bubbles. Same request as their own receivers; the
 * editor check, clash check and writes are the database's (supabase/tests/ai_training_test.sql, section 8).
 */

const KEY = "k".repeat(32);
const ENV = { AI_TRAINING_SYNC_KEY: KEY };

const T = "11111111-1111-1111-1111-111111111111";
const L = "33333333-3333-3333-3333-333333333333";
const bundle = {
  actorEmail: " Editor@Example.test ",
  tracks: [{ id: T, slug: "example-track", title: "Example Track", sort_order: 1 }],
  modules: [],
  lessons: [{ id: L, track_id: T, module_id: null, slug: "example-lesson", title: "Example lesson", summary: null, body_md: "Body", week_number: 1, sort_order: 1, status: "published", published_at: null }],
  content_pages: [{ key: "announcement", title: "Announcement", body_md: "Hello" }],
};

const request = (body: unknown, auth: string | null = `Bearer ${KEY}`) => ({
  headers: new Headers(auth ? { authorization: auth } : {}),
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
});

const deps = (over: Partial<ReceiveDeps> = {}): ReceiveDeps => ({
  config: syncReceiveConfig(ENV, true),
  store: vi.fn(async () => ({ ok: true as const, counts: { tracks: 1, modules: 0, lessons: 1, pages: 1 } })),
  ...over,
});

describe("the AI Training sync receiver", () => {
  it("is off (404) without a long enough key or the database settings", () => {
    expect(syncReceiveConfig({ AI_TRAINING_SYNC_KEY: "short" }, true)).toBeNull();
    expect(syncReceiveConfig({}, true)).toBeNull();
    expect(syncReceiveConfig(ENV, false)).toBeNull();
    expect(syncReceiveConfig(ENV, true)).toEqual({ key: KEY });
  });

  it("answers 404 when off, before reading anything", async () => {
    const d = deps({ config: null });
    expect((await receiveSync(request(bundle), d)).status).toBe(404);
    expect(d.store).not.toHaveBeenCalled();
  });

  it("refuses a missing or wrong key", async () => {
    const d = deps();
    expect((await receiveSync(request(bundle, null), d)).status).toBe(401);
    expect((await receiveSync(request(bundle, `Bearer ${"x".repeat(32)}`), d)).status).toBe(401);
    expect(d.store).not.toHaveBeenCalled();
  });

  it("refuses too large, unreadable or editor-less changes", async () => {
    const d = deps();
    expect((await receiveSync(request("x".repeat(MAX_SYNC_BYTES + 1)), d)).status).toBe(413);
    expect((await receiveSync(request("{not json"), d)).status).toBe(400);
    expect((await receiveSync(request([1, 2]), d)).status).toBe(400);
    expect((await receiveSync(request({ ...bundle, actorEmail: "" }), d)).status).toBe(403);
    expect(d.store).not.toHaveBeenCalled();
  });

  it("refuses rows the importer cannot validate", async () => {
    const d = deps();
    const bad = { ...bundle, lessons: [{ ...bundle.lessons[0], id: "not-a-uuid" }] };
    const result = await receiveSync(request(bad), d);
    expect(result.status).toBe(400);
    expect(d.store).not.toHaveBeenCalled();
  });

  it("stores a valid change once, as the editor's lower-cased email, with pages under their own name", async () => {
    const d = deps();
    const result = await receiveSync(request(bundle), d);
    expect(result).toEqual({ status: 200, body: { ok: true, counts: { tracks: 1, modules: 0, lessons: 1, pages: 1 } } });
    expect(d.store).toHaveBeenCalledTimes(1);
    const [email, rows] = (d.store as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(email).toBe("editor@example.test");
    expect(rows.lessons[0]).toMatchObject({ id: L, track_id: T, slug: "example-lesson", status: "published" });
    expect(rows.pages[0]).toMatchObject({ key: "announcement", body_md: "Hello" });
  });

  it("passes the database's refusal through in plain words", async () => {
    for (const [status, error] of [
      [403, "you are not an AI Training editor in the Leadership Hub"],
      [409, 'it already has a different lesson ("Other") using the web address "example-lesson". Change this lesson\'s web address and save again.'],
    ] as const) {
      const result = await receiveSync(request(bundle), deps({ store: async () => ({ ok: false, status, error }) }));
      expect(result).toEqual({ status, body: { error } });
    }
    expect((await receiveSync(request(bundle), deps({ store: async () => ({ ok: false, status: 418, error: "x" }) }))).status).toBe(500);
    expect((await receiveSync(request(bundle), deps({ store: async () => Promise.reject(new Error("down")) }))).body).toEqual({ error: "the change could not be saved there" });
  });
});

describe("the service key in the sync path", () => {
  // Two functions since 7 Dec 2026 (changed on purpose): the second rings the bell for work submitted in Ask Sunny / Ask
  // Bubbles (public.ai_training_notify_remote, migration 20261229120000), and the service key still reaches nothing else.
  // Three since 15 Dec 2026 (changed on purpose, Pau: "make sure this syncs to those who actually submitted ... in all
  // apps"): public.ai_training_submitters (migration 20270104120000) reads who submitted, names, statuses and times only.
  // Four since 28 Dec 2026 (changed on purpose, Pau: marks set in one app never reached the others):
  // public.ai_training_assignment_roster (migration 20270112120000) reads the tracker's roster, marks and periods.
  it("calls exactly the four named database functions and never a table or Storage", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/ai-training/sync-store.server.ts", "utf8");
    expect(src.match(/\.rpc\(/g)).toHaveLength(4);
    expect(src.match(/\.rpc\((\w+)/g)).toEqual([".rpc(REMOTE_NOTIFY_FUNCTION", ".rpc(SUBMITTERS_FUNCTION", ".rpc(ROSTER_FUNCTION", ".rpc(SYNC_FUNCTION"]);
    expect(src).toContain('SUBMITTERS_FUNCTION = "ai_training_submitters"');
    expect(src).toContain('ROSTER_FUNCTION = "ai_training_assignment_roster"');
    expect(src).toContain('SYNC_FUNCTION = "ai_training_sync_receive"');
    expect(src).toContain('REMOTE_NOTIFY_FUNCTION = "ai_training_notify_remote"');
    expect(src).not.toMatch(/\.from\(|\.storage\b/);
  });
});
