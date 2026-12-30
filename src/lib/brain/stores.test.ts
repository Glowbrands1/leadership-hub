import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/people/data.server", () => ({ loadPeople: vi.fn() }));
import { loadPeople } from "@/lib/people/data.server";
import { autofill } from "./autofill";
import { isReady, toBrainPerson, type BrainPersonRow } from "./people";
import { assignStores, storeCodes } from "./stores.server";

const row = (change: Partial<BrainPersonRow>): BrainPersonRow => ({ user_id: null, name: "A", roles: [], rooms: [], disabled: false, app_role: "salon_director", company: "stc", link: null, ...change });
const user = (email: string, primaryAreaId: string | null, status = "active", also: string[] = []) => ({ email, status, scope: { level: "salon", primaryAreaId, alsoCoversAreaIds: also } });
const app = (...users: unknown[]) => ({ ok: true, directory: { users } });
const answer = (sunny: unknown, bubbles: unknown) =>
  vi.mocked(loadPeople).mockResolvedValue({ ok: true, data: { hub: { people: [{ id: "u1", email: "Ada@x.test", emails: ["ada@old.test"] }] }, apps: { sunny, bubbles }, scorecards: null } } as never);

it("app areas to store codes: only stores of that brand", () => {
  expect(storeCodes("stc", { primaryAreaId: "loc-0309", alsoCoversAreaIds: ["loc-0307", "loc-9999"] })).toEqual(["0307", "0309"]);
  expect(storeCodes("bcs", { primaryAreaId: "loc-66", alsoCoversAreaIds: [] })).toEqual(["66"]);
  expect(storeCodes("stc", { primaryAreaId: "dist-north", alsoCoversAreaIds: [] })).toEqual([]);
});

it("finds people by any of their emails, and someone new by the md5 of theirs, leaving out turned-off accounts", async () => {
  answer(app(user("ada@old.test", "loc-0309"), user("nia@x.test", "loc-0410"), user("off@x.test", "loc-0307", "disabled")), app(user("ada@x.test", "loc-66")));
  const md5 = (email: string) => createHash("md5").update(email).digest("hex");
  const { rows, missing } = await assignStores([row({ user_id: "u1" }), row({ woven_id: md5("nia@x.test") }), row({ woven_id: md5("off@x.test") })]);
  expect(missing).toBeNull();
  expect(rows.map((r) => r.assigned)).toEqual([["66", "0309"], ["0410"], []]);
  expect(rows.map((r) => autofill(r).stores)).toEqual([["0309"], ["0410"], []]);
  expect(rows.map((r) => isReady(toBrainPerson(r, null)))).toEqual([true, true, false]);
});

it("says so when stores cannot be read, and keeps the people", async () => {
  answer({ ok: false, message: "" }, app());
  expect((await assignStores([row({})])).missing).toContain("Ask Sunny");
  vi.mocked(loadPeople).mockResolvedValue({ ok: false, reason: "forbidden" });
  expect(await assignStores([row({})])).toMatchObject({ rows: [{ name: "A" }], missing: expect.stringContaining("only for Hub admins") });
  vi.mocked(loadPeople).mockRejectedValue(new Error("down"));
  expect((await assignStores([row({})])).missing).toContain("could not be read");
});

it("a DM or leader has every store, whatever their app account says", () => {
  expect(autofill(row({ app_role: "district_manager", assigned: ["0309"] })).stores).toEqual([]);
  expect(autofill(row({ name: "Curt Bowen", assigned: ["0309"] })).stores).toEqual([]);
});
