import { createServer, type IncomingMessage, type Server } from "node:http";
import type { Page } from "@playwright/test";

/**
 * A tiny local stand-in for /api/assistant. It streams the AI SDK UI message
 * protocol (SSE) with real delays, so tests see reasoning stream, tool calls,
 * web sources and an answer arrive in order, with no network and no API key.
 */
type Chunk = Record<string, unknown>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const LONG_DOC = [
  "## Lease renewal plan",
  "",
  "| Salon | Notice due | Days left | Recommendation |",
  "| --- | --- | --- | --- |",
  ...Array.from({ length: 14 }, (_, i) => `| Salon ${i + 1} | 2026-12-${String((i % 28) + 1).padStart(2, "0")} | ${40 + i} | ${i % 2 ? "Renew" : "Renegotiate"} |`),
  "",
  "### Talking points",
  ...Array.from({ length: 10 }, (_, i) => `- Point ${i + 1}: lead with occupancy data and a 5-year option.`),
].join("\n");

function scenario(question: string): { chunks: Chunk[]; delays: Record<number, number> } {
  const text = (id: string, body: string): Chunk[] => [
    { type: "text-start", id },
    ...body.match(/[\s\S]{1,60}/g)!.map((delta) => ({ type: "text-delta", id, delta })),
    { type: "text-end", id },
  ];
  if (/doc|plan|renewal/i.test(question)) {
    return { chunks: [{ type: "start" }, { type: "start-step" }, ...text("t1", LONG_DOC), { type: "finish-step" }, { type: "finish" }], delays: {} };
  }
  if (/slow/i.test(question)) {
    return { chunks: [{ type: "start" }, { type: "start-step" }, ...text("t1", "Working on a very long answer ".repeat(40)), { type: "finish-step" }, { type: "finish" }], delays: { 3: 4000 } };
  }
  if (/lease|notice/i.test(question)) {
    const hits = [{ type: "web_search_result", url: "https://www.icsc.org/renewals", title: "Renewal playbook", pageAge: null }];
    return {
      chunks: [
        { type: "start" },
        { type: "start-step" },
        { type: "reasoning-start", id: "r1" },
        { type: "reasoning-delta", id: "r1", delta: "The user wants leases with a notice date in 60 days. " },
        { type: "reasoning-delta", id: "r1", delta: "I should read the Leases report, then add outside context on soft markets." },
        { type: "reasoning-end", id: "r1" },
        { type: "tool-input-available", toolCallId: "c1", toolName: "getSalonDetails", input: { part: "leases" } },
        { type: "tool-output-available", toolCallId: "c1", output: { source: "Salon Details · Leases", href: "/salon/details", data: { leases: [{ salon: "Lincoln South", noticeDeadline: "2026-12-15" }], note: "Live data from Salon Details." } } },
        { type: "tool-input-available", toolCallId: "c2", toolName: "web_search", input: { query: "retail lease renewal soft market" }, providerExecuted: true },
        { type: "tool-output-available", toolCallId: "c2", output: hits, providerExecuted: true },
        { type: "source-url", sourceId: "s1", url: "https://www.icsc.org/renewals", title: "Renewal playbook" },
        { type: "source-url", sourceId: "s2", url: "https://www.example.com/market-report", title: "Market report" },
        ...text("t1", "**Lincoln South** has a notice date of 11/30/2026, 40 days out. In a soft market you have leverage: ask for a shorter term, free rent, and a rent cap."),
        { type: "finish-step" },
        { type: "finish" },
      ],
      // pause mid-reasoning (index 4) and while the report tool runs (index 6) so tests can observe both in-flight states
      delays: { 4: 1200, 6: 800 },
    };
  }
  return { chunks: [{ type: "start" }, { type: "start-step" }, ...text("t1", `You said: ${question.slice(0, 80)}`), { type: "finish-step" }, { type: "finish" }], delays: {} };
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => resolve(b));
  });
}

export interface MockAssistant {
  url: string;
  bodies: Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  close: () => Promise<void>;
}

export async function startMockAssistant(): Promise<MockAssistant> {
  const bodies: MockAssistant["bodies"] = [];
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, GET, OPTIONS" };
  const server: Server = createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors).end();
      return;
    }
    const body = JSON.parse((await readBody(req)) || "{}");
    bodies.push(body);
    const last = [...(body.messages ?? [])].reverse().find((m: { role: string }) => m.role === "user");
    const question: string = last?.parts?.find((p: { type: string }) => p.type === "text")?.text ?? "";
    const { chunks, delays } = scenario(question);
    res.writeHead(200, { ...cors, "content-type": "text/event-stream", "cache-control": "no-cache", "x-vercel-ai-ui-message-stream": "v1" });
    for (const [i, chunk] of chunks.entries()) {
      if (res.destroyed) return;
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      await sleep(delays[i] ?? 15);
    }
    res.write("data: [DONE]\n\n");
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}/api/assistant`,
    bodies,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

/** Point the page's /api/assistant at the mock. `configured: false` simulates a missing API key. */
export async function mockAssistantApi(page: Page, mock: MockAssistant, { configured = true } = {}) {
  await page.route("**/api/assistant", async (route) => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: { configured } });
    return route.continue({ url: mock.url });
  });
}
