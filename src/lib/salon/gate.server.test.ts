import { describe, expect, it } from "vitest";
import { GATE_MAX_AGE, handleUnlock, issueToken, passwordMatches, safeReturnPath, salonAccess, tokenValid } from "./gate.server";

const NOW = Date.UTC(2026, 9, 23);

describe("Salon Details password gate", () => {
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
    const env = { SALON_DATA_SOURCE: "encrypted", SALON_PASSWORD: "pw" };
    expect(salonAccess(env, undefined, NOW).status).toBe("locked");
    expect(salonAccess(env, issueToken("pw", NOW), NOW).status).toBe("open");
    expect(salonAccess({ SALON_DATA_SOURCE: "encrypted" }, undefined, NOW).status).toBe("misconfigured");
    expect(salonAccess({ SALON_PASSWORD: "pw" }, undefined, NOW).status).toBe("locked");
  });

  it("needs no password for the fictional sample set or the database (which checks each person)", () => {
    expect(salonAccess({ SALON_DATA_SOURCE: "sample", SALON_PASSWORD: "pw" }, undefined, NOW).status).toBe("open");
    expect(salonAccess({ SALON_DATA_SOURCE: "supabase", SALON_PASSWORD: "pw" }, undefined, NOW).status).toBe("open");
    expect(salonAccess({}, undefined, NOW).status).toBe("open");
  });

  it("only returns to Salon Details addresses on this site after unlocking", () => {
    expect(safeReturnPath("/salon?salon=KS-TST&tab=lease")).toBe("/salon?salon=KS-TST&tab=lease");
    expect(safeReturnPath("/salon/details")).toBe("/salon/details");
    for (const bad of ["https://evil.example/salon", "//evil.example", "/l10", "/salon/../l10", "/salon?x=<script>", null]) {
      expect(safeReturnPath(bad)).toBe("/salon");
    }
  });

  it("unlock form: right password sets access and returns to the view; wrong password and other sites get nothing", async () => {
    const env = { SALON_PASSWORD: "pw" };
    const form = (password: string, next = "/salon?salon=KS-TST") => {
      const f = new FormData();
      f.set("password", password);
      f.set("next", next);
      return f;
    };
    const ok = await handleUnlock(form("pw"), true, env, NOW);
    expect(ok.status).toBe(303);
    expect(ok.location).toBe("/salon?salon=KS-TST");
    expect(tokenValid(ok.token, "pw", NOW)).toBe(true);

    const wrong = await handleUnlock(form("nope"), true, env, NOW);
    expect(wrong).toEqual({ status: 303, location: "/salon?salon=KS-TST&unlock=failed" });

    expect(await handleUnlock(form("pw"), false, env, NOW)).toEqual({ status: 403 });
    expect((await handleUnlock(form("pw"), true, {}, NOW)).token).toBeUndefined();
  });
});
