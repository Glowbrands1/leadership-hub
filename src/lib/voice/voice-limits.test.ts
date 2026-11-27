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

  it("Manila day boundary: 15:59:59 UTC counts in the old day, 16:00:00 UTC in the new one", () => {
    const before = new Date("2026-11-26T15:59:59Z");
    const after = new Date("2026-11-26T16:00:00Z");
    expect(L.manilaDay(before)).toBe("2026-11-26");
    expect(L.manilaDay(after)).toBe("2026-11-27");
    expect(L.manilaDayStart(before).toISOString()).toBe("2026-11-25T16:00:00.000Z");
    expect(L.manilaDayStart(after).toISOString()).toBe("2026-11-26T16:00:00.000Z");
    expect(L.secondsUntilManilaMidnight(before)).toBe(1);
    expect(L.secondsUntilManilaMidnight(after)).toBe(86_400);
  });

  it("clamps the browser's clip length the way the database does", () => {
    expect(L.clampClipSeconds(0.1)).toBe(0.5);
    expect(L.clampClipSeconds(12.3)).toBe(12.3);
    expect(L.clampClipSeconds(500)).toBe(60);
    expect(L.clampClipSeconds(Number.NaN)).toBe(60);
  });

  it("the database migration uses the same caps and the Manila day", () => {
    const sql = readFileSync("supabase/migrations/20261214120000_voice_usage.sql", "utf8");
    expect(sql).toContain(`v_minute >= ${L.PER_USER_PER_MINUTE}`);
    expect(sql).toContain(`v_day_count >= ${L.PER_USER_PER_DAY}`);
    expect(sql).toContain(`v_day_secs + v_clip > ${L.PER_USER_AUDIO_SECONDS_PER_DAY}`);
    expect(sql).toContain(`v_company + v_clip > ${L.COMPANY_AUDIO_SECONDS_PER_DAY}`);
    expect(sql).toContain(`0.5), 60)`);
    expect(sql).toContain("'Asia/Manila'");
    expect(sql).toContain("interval '60 seconds'");
  });

  it("the route's maxDuration matches", () => {
    const route = readFileSync("src/app/api/voice/route.ts", "utf8");
    expect(route).toContain(`export const maxDuration = ${L.ROUTE_MAX_SECONDS};`);
    expect(route).not.toMatch(/^export const (runtime|dynamic)\b/m);
  });
});
