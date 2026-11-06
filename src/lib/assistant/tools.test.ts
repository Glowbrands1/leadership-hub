/* eslint-disable @typescript-eslint/no-explicit-any -- tool results are asserted structurally in tests */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { rateLimit, resetRateLimit } from "./ratelimit";
import { estimateCost, resolveModel } from "./config";
import { ISSUES, MEASURABLES, PAST_MEETINGS, ROCKS, TODOS } from "../data/l10";
import { LOCATIONS } from "../data/locations";
import { ORG_ROLES } from "../data/org";
import { getBusinessPlan, getFinancials, getHvac, getL10, getLeases, getLocations, getOrgChart, reportTools } from "./tools";

type Result = { source: string; href: string; data: any };
const exec = (name: keyof typeof reportTools, input: unknown) =>
  (reportTools[name].execute as (i: unknown, o: unknown) => Promise<Result>)(input, { toolCallId: "t", messages: [] });

describe("report tools return { source, href, data }", () => {
  it("getFinancials: location + period", () => {
    const r = getFinancials({ location: "Omaha West", period: "ytd" });
    expect(r.source).toBe("Financials · Omaha West, Year to date");
    expect(r.href).toBe("/financials?period=ytd");
    expect(r.data).toMatchObject({ scope: "Omaha West", period: "Year to date" });
    expect((r.data as any).kpis.revenue).toMatch(/^\$/);
    expect((r.data as any).revenueTrendLast6CompleteMonths).toHaveLength(6);
  });

  it("getFinancials: region code and unknown location", () => {
    expect(getFinancials({ location: "KS" }).source).toContain("KS region");
    const bad = getFinancials({ location: "Atlantis" });
    expect((bad.data as any).error).toMatch(/No location matches/);
  });

  it("getLeases: notice within 60 days finds Lincoln South only", () => {
    const r = getLeases({ noticeWithinDays: 60 });
    const leases = (r.data as any).leases;
    expect(leases).toHaveLength(1);
    expect(leases[0]).toMatchObject({ location: "Lincoln South", status: "Notice soon", daysToNotice: 40 });
    expect(r.href).toBe("/leases");
  });

  it("getLeases: location scope and status filter", () => {
    const r = getLeases({ location: "wichita-east" });
    expect(r.href).toBe("/leases?location=wichita-east");
    expect((r.data as any).leases[0].landlord).toBe("Eastgate Development Co.");
    expect((getLeases({ status: "Active" }).data as any).count).toBeGreaterThan(0);
  });

  it("getL10: every part", () => {
    expect((getL10({ part: "scorecard" }).data as any).measurables).toHaveLength(MEASURABLES.length);
    expect((getL10({ part: "rocks" }).data as any).rocks).toHaveLength(ROCKS.length);
    expect((getL10({ part: "todos" }).data as any).todos).toHaveLength(TODOS.length);
    expect((getL10({ part: "issues" }).data as any).issues).toHaveLength(ISSUES.length);
    const recaps = getL10({ part: "recaps" });
    expect((recaps.data as any).meetings).toHaveLength(PAST_MEETINGS.length);
    expect(recaps.source).toBe("L10 · Past meeting recaps");
  });

  it("getHvac: Overland Park is overdue and links to the HVAC tab", () => {
    const r = getHvac({ location: "Overland Park" });
    expect(r.href).toBe("/salon?location=overland-park&tab=hvac");
    expect((r.data as any).locations[0].worstStatus).toBe("Overdue");
  });

  it("getBusinessPlan, getLocations, getOrgChart", () => {
    expect(getBusinessPlan()).toMatchObject({ href: "/business-plan", source: "Business Plan · 2026" });
    expect((getLocations().data as any).locations).toHaveLength(LOCATIONS.length);
    const org = getOrgChart();
    expect(org.href).toBe("/org-chart");
    expect((org.data as any).openSeats).toBe(ORG_ROLES.filter((r) => r.name === null).length);
  });

  it("tool wrappers execute and validate input", async () => {
    expect((await exec("getL10", { part: "rocks" })).source).toBe("L10 · Rocks, Q4 2026");
    expect((await exec("getLocations", {})).href).toBe("/salon");
    const schema = (reportTools.getL10.inputSchema as any)["~standard"];
    expect((await schema.validate({ part: "bogus" })).issues).toBeDefined();
  });
});

describe("assistant is read-only", () => {
  it("exposes only get* tools: no write, update, delete, email or notify", () => {
    const names = Object.keys(reportTools);
    expect(names.sort()).toEqual(["getBusinessPlan", "getFinancials", "getHvac", "getL10", "getLeases", "getLocations", "getOrgChart"]);
    for (const n of names) expect(n).not.toMatch(/write|update|set|add|create|delete|remove|send|email|notify|save|mutate/i);
  });

  it("tool code never touches storage, network or mutating APIs", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/assistant/tools.ts"), "utf8");
    expect(src).not.toMatch(/localStorage|fetch\(|\.push\(|\.splice\(|\.sort\(|delete |usePersistentState|setItem|nodemailer|resend|sendMail/);
  });

  it("data returned is a copy: running tools does not change the mock data", async () => {
    const { LEASES } = await import("../data/leases");
    const before = JSON.stringify(LEASES);
    getLeases({});
    getOrgChart();
    expect(JSON.stringify(LEASES)).toBe(before);
  });

  it("route registers only the report tools plus Anthropic web tools", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/assistant/route.ts"), "utf8");
    expect(src).toMatch(/\.\.\.reportTools/);
    expect(src.match(/tools: \{[\s\S]*?\n    \},/)![0]).not.toMatch(/write|update|delete|email|notify/i);
  });

  it("system prompt goes in `instructions` (AI SDK 7 rejects system messages in `messages` with AI_InvalidPromptError)", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/assistant/route.ts"), "utf8");
    expect(src).toMatch(/instructions: system,/);
    expect(src).not.toMatch(/messages: \[system/);
  });

  it("route registers the real Reporting lookup through the Reporting page's own loader", () => {
    const src = readFileSync(join(process.cwd(), "src/app/api/assistant/route.ts"), "utf8");
    expect(src).toMatch(/getSalonReports: makeReportingTool\(loadReporting\)/);
  });
});

describe("config + rate limit", () => {
  it("resolveModel: env default, Opus for Deep think", () => {
    expect(resolveModel(false, undefined)).toBe("claude-sonnet-5-5");
    expect(resolveModel(false, "claude-sonnet-5-5")).toBe("claude-sonnet-5-5");
    expect(resolveModel(true, "claude-sonnet-5-5")).toBe("claude-opus-5-5");
  });

  it("estimateCost: Sonnet $2/$10 and Opus $4/$20 per M tokens", () => {
    expect(estimateCost("claude-sonnet-5-5", { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(12);
    expect(estimateCost("claude-opus-5-5", { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(24);
  });

  it("rateLimit blocks after max within the window and recovers", () => {
    resetRateLimit();
    const cfg = { windowMs: 1000, max: 2 };
    expect(rateLimit("a", cfg, 0).ok).toBe(true);
    expect(rateLimit("a", cfg, 10).ok).toBe(true);
    expect(rateLimit("a", cfg, 20).ok).toBe(false);
    expect(rateLimit("b", cfg, 20).ok).toBe(true);
    expect(rateLimit("a", cfg, 1500).ok).toBe(true);
  });
});
