// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* A chat reopened from history whose attachment's bytes were not stored is answered, not refused (13 Nov 2026). */
const calls = vi.hoisted(() => ({ model: [] as { messages: { role: string; content: { type: string; text?: string }[] }[] }[] }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/assistant/question-log.server", () => ({ saveQuestion: async () => {} }));
vi.mock("@/lib/assistant/app-loaders.server", () => ({ appLoaders: {} }));
vi.mock("@/lib/reporting/data.server", () => ({ loadReporting: async () => ({}) }));
vi.mock("ai", async (orig) => {
  const real = await orig<typeof import("ai")>();
  return {
    ...real,
    streamText: (args: { messages: never }) => {
      calls.model.push(args as never);
      return { toUIMessageStreamResponse: () => new Response("ok") };
    },
  };
});

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  calls.model = [];
});
afterEach(() => vi.unstubAllEnvs());

const post = (parts: unknown[]) =>
  new Request("https://hub.example.test/api/assistant", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify({ messages: [{ id: "u", role: "user", parts }] }) });

describe("the assistant route and a reopened chat's attachments", () => {
  it("a file whose bytes were dropped from history becomes a note for the model (it was a 413 before)", async () => {
    const { POST } = await import("./route");
    const res = await POST(post([{ type: "text", text: "And the totals?" }, { type: "file", mediaType: "application/pdf", url: "", filename: "Plan.pdf" }]));
    expect(res.status).toBe(200);
    const texts = calls.model[0].messages[0].content.map((c) => c.text);
    expect(texts).toContain("[Attached earlier: Plan.pdf. Its contents are no longer available in this saved chat.]");
  });

  it("a file from somewhere else is still refused (413)", async () => {
    const { POST } = await import("./route");
    const res = await POST(post([{ type: "file", mediaType: "application/pdf", url: "https://elsewhere.example.test/a.pdf", filename: "a.pdf" }]));
    expect(res.status).toBe(413);
    expect(calls.model).toEqual([]);
  });
});
