import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Pau, 28 Dec 2026: "should be done (late)". Approving saves which period the work is for, wherever it was submitted.
 */
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));
const reviewSubmission = vi.fn();
const setSubmissionPeriod = vi.fn();
const reviewRemote = vi.fn();
vi.mock("@/lib/ai-training/data.server", () => ({
  reviewSubmission: (...a: unknown[]) => reviewSubmission(...a),
  setSubmissionPeriod: (...a: unknown[]) => setSubmissionPeriod(...a),
}));
vi.mock("@/lib/ai-training/remote.server", () => ({ reviewRemote: (...a: unknown[]) => reviewRemote(...a), openRemote: vi.fn() }));
vi.mock("@/lib/ai-training/assignments.server", () => ({ hubToday: () => "2026-12-28" }));
vi.mock("@/lib/ai-training/files.server", () => ({}));
vi.mock("@/lib/meetings/data.server", () => ({ fixtureMode: () => false }));
vi.mock("@/lib/meetings/files.fixture", () => ({ fixtureFiles: () => new Map() }));

const { reviewSubmissionAction, setSubmissionPeriodAction } = await import("./actions");
const ID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const OK = { ok: true, value: undefined };
const PERIOD = { month: "2026-12", half: 0 };

beforeEach(() => {
  refresh.mockReset();
  reviewSubmission.mockReset().mockResolvedValue(OK);
  reviewRemote.mockReset().mockResolvedValue(OK);
  setSubmissionPeriod.mockReset().mockResolvedValue(OK);
});

describe("approving for a period", () => {
  it("saves the review where the work was made, then the period in the Hub", async () => {
    expect(await reviewSubmissionAction({ id: ID, status: "approved", feedback: "", source: "bubbles", period: PERIOD })).toEqual(OK);
    expect(reviewRemote).toHaveBeenCalledWith({ app: "bubbles", id: ID, status: "approved", feedback: "" });
    expect(setSubmissionPeriod).toHaveBeenCalledWith({ app: "bubbles", id: ID, ...PERIOD });
    await reviewSubmissionAction({ id: ID, status: "approved", feedback: "", period: PERIOD });
    expect(setSubmissionPeriod).toHaveBeenLastCalledWith({ app: "hub", id: ID, ...PERIOD });
  });

  it("saves no period when the review was refused", async () => {
    reviewRemote.mockResolvedValue({ ok: false, message: "No" });
    expect(await reviewSubmissionAction({ id: ID, status: "approved", feedback: "", source: "sunny", period: PERIOD })).toEqual({ ok: false, message: "No" });
    expect(setSubmissionPeriod).not.toHaveBeenCalled();
  });

  it("says so when the review was saved and the period was not", async () => {
    setSubmissionPeriod.mockResolvedValue({ ok: false, message: "Try again." });
    const result = await reviewSubmissionAction({ id: ID, status: "approved", feedback: "", period: PERIOD });
    expect(result).toEqual({ ok: false, message: "The review was saved, but not the period it is for. Try again. Open Approved to set it." });
    expect(refresh).toHaveBeenCalled();
  });

  it("refuses a period the tracker does not have, before saving anything", async () => {
    for (const period of [{ month: "2027-01", half: 0 }, { month: "2026-09", half: 1 }, { month: "2026-12", half: 2 }]) {
      expect(await reviewSubmissionAction({ id: ID, status: "approved", feedback: "", period })).toEqual({ ok: false, message: "Unknown assignment period." });
      expect((await setSubmissionPeriodAction({ id: ID, period })).ok).toBe(false);
    }
    expect(reviewSubmission).not.toHaveBeenCalled();
    expect(setSubmissionPeriod).not.toHaveBeenCalled();
  });
});
