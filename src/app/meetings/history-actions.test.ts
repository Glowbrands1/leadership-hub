import { beforeEach, describe, expect, it, vi } from "vitest";

const admin = vi.fn();
const data = {
  listMyMeetings: vi.fn(),
  getVersion: vi.fn(),
  loadMeeting: vi.fn(),
  saveMeeting: vi.fn(),
};
vi.mock("server-only", () => ({}));
vi.mock("@/lib/access.server", () => ({ viewerIsAdmin: () => admin() }));
vi.mock("@/lib/meetings/data.server", () => ({
  listMyMeetings: () => data.listMyMeetings(),
  getVersion: (...a: unknown[]) => data.getVersion(...a),
  loadMeeting: (...a: unknown[]) => data.loadMeeting(...a),
  saveMeeting: (...a: unknown[]) => data.saveMeeting(...a),
}));

import { restoreVersionAction } from "./history-actions";

beforeEach(() => {
  vi.clearAllMocks();
  admin.mockResolvedValue(true);
  data.listMyMeetings.mockResolvedValue({ ok: true, meetings: [{ key: "leadership" }] });
  data.getVersion.mockResolvedValue({ ok: true, doc: { rocks: ["old"], timer: { oldClock: true } } });
  data.loadMeeting.mockResolvedValue({ ok: true, loaded: { version: 5, updatedAt: null, doc: { rocks: ["now"], timer: { liveClock: true } } } });
  data.saveMeeting.mockResolvedValue({ ok: true, version: 6, updatedAt: "x" });
});

describe("restoreVersionAction", () => {
  it("saves the old document as a NEW version on top of the current one (version-checked), keeping the live clock", async () => {
    expect(await restoreVersionAction("leadership", 2)).toEqual({ ok: true, version: 6 });
    expect(data.saveMeeting).toHaveBeenCalledWith("leadership", 5, { rocks: ["old"], timer: { liveClock: true } });
  });
  it("is for hub admins only", async () => {
    admin.mockResolvedValue(false);
    expect(await restoreVersionAction("leadership", 2)).toEqual({ ok: false, message: "Only a Leadership Hub admin can restore a version." });
    expect(data.saveMeeting).not.toHaveBeenCalled();
  });
  it("refuses a meeting the person cannot open, an unknown meeting, a bad or missing version, and the current version", async () => {
    data.listMyMeetings.mockResolvedValue({ ok: true, meetings: [{ key: "stc-dm" }] });
    expect((await restoreVersionAction("leadership", 2)).ok).toBe(false);
    data.listMyMeetings.mockResolvedValue({ ok: true, meetings: [{ key: "leadership" }] });
    for (const [k, v] of [["nope", 2], ["leadership", 0], ["leadership", 1.5], ["leadership", -3]] as const) expect((await restoreVersionAction(k, v)).ok).toBe(false);
    data.getVersion.mockResolvedValue({ ok: true, doc: null });
    expect(await restoreVersionAction("leadership", 99)).toEqual({ ok: false, message: "That version does not exist." });
    data.getVersion.mockResolvedValue({ ok: true, doc: { a: 1 } });
    expect(await restoreVersionAction("leadership", 5)).toEqual({ ok: false, message: "That is already the current version." });
    expect(data.saveMeeting).not.toHaveBeenCalled();
  });
  it("says so when someone saved first or the database is unavailable, and changes nothing", async () => {
    data.saveMeeting.mockResolvedValue({ ok: false, kind: "stale", latest: { version: 6, updatedAt: null, doc: {} } });
    expect((await restoreVersionAction("leadership", 2)).ok).toBe(false);
    data.saveMeeting.mockResolvedValue({ ok: false, kind: "unavailable", message: "x" });
    expect(await restoreVersionAction("leadership", 2)).toEqual({ ok: false, message: "The restore did not go through. Nothing was changed." });
    data.loadMeeting.mockResolvedValue({ ok: false, reason: "unavailable" });
    expect((await restoreVersionAction("leadership", 2)).ok).toBe(false);
  });
});
