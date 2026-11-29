import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as L from "./voice-limits";

describe("voice limits", () => {
  it("are the agreed numbers", () => {
    expect(L.MAX_SECONDS).toBe(60);
    expect(L.MIN_SECONDS).toBe(0.5);
    expect(L.MIN_BYTES).toBe(1024);
    expect(L.MAX_BYTES).toBe(3 * 1024 * 1024);
    expect(L.PER_USER_PER_MINUTE).toBe(10);
    expect(L.PER_USER_PER_DAY).toBe(120);
    expect(L.PER_USER_AUDIO_SECONDS_PER_DAY).toBe(1800);
    expect(L.COMPANY_AUDIO_SECONDS_PER_DAY).toBe(10800);
    expect(L.ROUTE_MAX_SECONDS).toBe(45);
    expect(L.PROVIDER_TIMEOUT_MS).toBe(28_000);
    expect(L.RETRY_MIN_REMAINING_MS).toBe(8_000);
    expect(L.RETRY_MAX_WAIT_MS).toBe(2_000);
    expect(L.USD_PER_HOUR).toBe(0.35);
  });

  it("the Central day (America/Chicago; the owner: \"central\"): 23:59:59 CST is the old day, 00:00:00 CST the new one", () => {
    const before = new Date("2026-11-27T05:59:59Z");
    const after = new Date("2026-11-27T06:00:00Z");
    expect(L.voiceDay(before)).toBe("2026-11-26");
    expect(L.voiceDay(after)).toBe("2026-11-27");
    expect(L.voiceDayStart(before).toISOString()).toBe("2026-11-26T06:00:00.000Z");
    expect(L.voiceDayStart(after).toISOString()).toBe("2026-11-27T06:00:00.000Z");
    expect(L.secondsUntilNextVoiceDay(before)).toBe(1);
    expect(L.secondsUntilNextVoiceDay(after)).toBe(86_400);
    // Manila's midnight (16:00 UTC, 10:00 CST) is the same day now.
    expect(L.voiceDay(new Date("2026-11-27T16:00:00Z"))).toBe("2026-11-27");
    // Summer (CDT): 05:00 UTC.
    expect(L.voiceDayStart(new Date("2026-07-16T04:59:59Z")).toISOString()).toBe("2026-07-15T05:00:00.000Z");
    expect(L.voiceDayStart(new Date("2026-07-16T05:00:00Z")).toISOString()).toBe("2026-07-16T05:00:00.000Z");
  });

  it("the daylight-saving change days: 8 Mar 2026 is 23 hours, 1 Nov 2026 is 25", () => {
    expect(L.voiceDayStart(new Date("2026-03-08T08:00:00Z")).toISOString()).toBe("2026-03-08T06:00:00.000Z"); // 03:00 CDT
    expect(L.voiceDay(new Date("2026-03-09T04:59:59Z"))).toBe("2026-03-08"); // 23:59:59 CDT
    expect(L.secondsUntilNextVoiceDay(new Date("2026-03-08T06:00:00Z"))).toBe(23 * 3600);
    expect(L.voiceDayStart(new Date("2026-11-01T07:30:00Z")).toISOString()).toBe("2026-11-01T05:00:00.000Z"); // 01:30 CST, the repeated hour
    expect(L.voiceDay(new Date("2026-11-02T05:59:59Z"))).toBe("2026-11-01"); // 23:59:59 CST
    expect(L.secondsUntilNextVoiceDay(new Date("2026-11-01T05:00:00Z"))).toBe(25 * 3600);
  });

  it("clamps the browser's clip length the way the database does", () => {
    expect(L.clampClipSeconds(0.1)).toBe(0.5);
    expect(L.clampClipSeconds(12.3)).toBe(12.3);
    expect(L.clampClipSeconds(500)).toBe(60);
    expect(L.clampClipSeconds(Number.NaN)).toBe(60);
  });

  it("the database migration uses the same caps and the Central day", () => {
    // The caps' current definition: voice_usage_start as 20261221120000 re-creates it, with the Central day.
    const sql = readFileSync("supabase/migrations/20261221120000_voice_usage_central_day.sql", "utf8");
    expect(sql).toContain(`v_minute >= ${L.PER_USER_PER_MINUTE}`);
    expect(sql).toContain(`v_day_count >= ${L.PER_USER_PER_DAY}`);
    expect(sql).toContain(`v_day_secs + v_clip > ${L.PER_USER_AUDIO_SECONDS_PER_DAY}`);
    expect(sql).toContain(`v_company + v_clip > ${L.COMPANY_AUDIO_SECONDS_PER_DAY}`);
    expect(sql).toContain(`0.5), 60)`);
    const code = sql.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n");
    expect(code.match(/at time zone '([^']+)'/g)?.every((match) => match.includes(L.VOICE_DAY_TIME_ZONE))).toBe(true);
    expect(L.VOICE_DAY_TIME_ZONE).toBe("America/Chicago");
    expect(code).not.toMatch(/Manila'|interval '1 day'/);
    expect(sql).toContain("interval '60 seconds'");
  });

  it("the route's maxDuration matches", () => {
    const route = readFileSync("src/app/api/voice/route.ts", "utf8");
    expect(route).toContain(`export const maxDuration = ${L.ROUTE_MAX_SECONDS};`);
    expect(route).not.toMatch(/^export const (runtime|dynamic)\b/m);
  });
});
