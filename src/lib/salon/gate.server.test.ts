import { beforeEach, describe, expect, it } from "vitest";
import { GATE_MAX_AGE, FAILURE_WINDOW_MS, MIN_PASSWORD_LENGTH, handleUnlock, issueToken, lockedOut, passwordMatches, resetFailuresForTests, safeReturnPath, salonAccess, tokenValid } from "./gate.server";

const PW = "a-long-test-passphrase";

const NOW = Date.UTC(2026, 9, 23);

describe("Salon Details password gate", () => {
  beforeEach(() => resetFailuresForTests());
  it("accepts only the exact password", () => {
    expect(passwordMatches("correct horse", "correct horse")).toBe(true);
    expect(passwordMatches("correct hors", "correct horse")).toBe(false);
    expect(passwordMatches("", "correct horse")).toBe(false);
  });

  it("issues a cookie that is valid until it expires", () => {
    const t = issueToken("pw", NOW);
    expect(tokenValid(t, "pw", NOW)).toBe(true);
    expect(tokenValid(t, "pw", NOW + (GATE_MAX_AGE - 1) * 1000)).toBe(true);
    expect(tokenValid(t, "pw", NOW + GATE_MAX_AGE * 1000)).toBe(false);
  });

  it("locks everyone out when the password changes, and rejects forged or altered cookies", () => {
    const t = issueToken("old password", NOW);
    expect(tokenValid(t, "new password", NOW)).toBe(false);
    const [exp, mac] = t.split(".");
    expect(tokenValid(`${Number(exp) + 999999}.${mac}`, "old password", NOW)).toBe(false);
    expect(tokenValid(`${exp}.forged`, "old password", NOW)).toBe(false);
    expect(tokenValid(undefined, "old password", NOW)).toBe(false);
    expect(tokenValid("garbage", "old password", NOW)).toBe(false);
  });

  it("locks real data behind the password, and never shows the encrypted copy without one", () => {
    const env = { SALON_DATA_SOURCE: "encrypted", SALON_PASSWORD: PW };
    expect(salonAccess(env, undefined, NOW).status).toBe("locked");
    expect(salonAccess(env, issueToken(PW, NOW), NOW).status).toBe("open");
    expect(salonAccess({ SALON_DATA_SOURCE: "encrypted", SALON_PASSWORD: "short" }, issueToken("short", NOW), NOW).status).toBe("misconfigured");
    const nineteen = "x".repeat(MIN_PASSWORD_LENGTH - 1);
    expect(MIN_PASSWORD_LENGTH).toBe(20);
    expect(salonAccess({ SALON_DATA_SOURCE: "encrypted", SALON_PASSWORD: nineteen }, issueToken(nineteen, NOW), NOW).status).toBe("misconfigured");
    const twenty = "x".repeat(MIN_PASSWORD_LENGTH);
    expect(salonAccess({ SALON_DATA_SOURCE: "encrypted", SALON_PASSWORD: twenty }, issueToken(twenty, NOW), NOW).status).toBe("open");
    expect(salonAccess({ SALON_DATA_SOURCE: "encrypted" }, undefined, NOW).status).toBe("misconfigured");
    expect(salonAccess({ SALON_PASSWORD: PW }, undefined, NOW).status).toBe("locked");
  });

  it("needs no password for the fictional sample set or the database (which checks each person)", () => {
    expect(salonAccess({ SALON_DATA_SOURCE: "sample", SALON_PASSWORD: "pw" }, undefined, NOW).status).toBe("open");
    expect(salonAccess({ SALON_DATA_SOURCE: "supabase", SALON_PASSWORD: "pw" }, undefined, NOW).status).toBe("open");
    expect(salonAccess({}, undefined, NOW).status).toBe("open");
  });

  it("only returns to Salon Details addresses on this site after unlocking", () => {
    expect(safeReturnPath("/salon?salon=KS-TST&tab=lease")).toBe("/salon?salon=KS-TST&tab=lease");
    expect(safeReturnPath("/leases/stc?salon=KS-TST&view=docs")).toBe("/leases/stc?salon=KS-TST&view=docs");
    expect(safeReturnPath("/leases/bcs")).toBe("/salon"); // only pages behind the gate
    expect(safeReturnPath("/leases/stcx")).toBe("/salon");
    expect(safeReturnPath("/salon/details")).toBe("/salon/details");
    for (const bad of ["https://evil.example/salon", "//evil.example", "/l10", "/salon/../l10", "/salon?x=<script>", null]) {
      expect(safeReturnPath(bad)).toBe("/salon");
    }
  });

  it("unlock form: right password sets access and returns to the view; wrong password and other sites get nothing", async () => {
    const env = { SALON_PASSWORD: PW };
    const form = (password: string, next = "/salon?salon=KS-TST") => {
      const f = new FormData();
      f.set("password", password);
      f.set("next", next);
      return f;
    };
    const ok = await handleUnlock(form(PW), true, env, "1.1.1.1", NOW, 0);
    expect(ok.status).toBe(303);
    expect(ok.location).toBe("/salon?salon=KS-TST");
    expect(tokenValid(ok.token, PW, NOW)).toBe(true);

    expect(await handleUnlock(form("nope"), true, env, "1.1.1.1", NOW, 0)).toEqual({ status: 303, location: "/salon?salon=KS-TST&unlock=failed" });
    expect(await handleUnlock(form(PW), false, env, "1.1.1.1", NOW, 0)).toEqual({ status: 403 });
    expect((await handleUnlock(form("short"), true, { SALON_PASSWORD: "short" }, "1.1.1.1", NOW, 0)).token).toBeUndefined();
  });

  it("locks an address out after repeated wrong guesses, even for the right password, until the window passes", async () => {
    const env = { SALON_PASSWORD: PW };
    const form = (password: string) => {
      const f = new FormData();
      f.set("password", password);
      return f;
    };
    for (let i = 0; i < 4; i++) expect((await handleUnlock(form("guess" + i), true, env, "6.6.6.6", NOW, 0)).location).toBe("/salon?unlock=failed");
    expect((await handleUnlock(form("guess4"), true, env, "6.6.6.6", NOW, 0)).location).toBe("/salon?unlock=locked");
    expect(lockedOut("6.6.6.6", NOW)).toBe(true);
    const during = await handleUnlock(form(PW), true, env, "6.6.6.6", NOW + 1000, 0);
    expect(during).toEqual({ status: 303, location: "/salon?unlock=locked" });
    expect((await handleUnlock(form(PW), true, env, "7.7.7.7", NOW, 0)).token).toBeDefined();
    const after = await handleUnlock(form(PW), true, env, "6.6.6.6", NOW + FAILURE_WINDOW_MS + 1, 0);
    expect(after.token).toBeDefined();
  });
});
