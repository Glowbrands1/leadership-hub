import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AssignmentPeriod } from "@/lib/ai-training/assignments";

/*
 * Pau, 28 Dec 2026: "should be done (late)". Approving saves which period the work is for, wherever it was submitted.
 */
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh: () => refresh() }));
const reviewSubmission = vi.fn();
const setSubmissionPeriod = vi.fn();
const setAssignmentMark = vi.fn();
const setAssignmentPerson = vi.fn();
const reviewRemote = vi.fn();
vi.mock("@/lib/ai-training/data.server", () => ({
  reviewSubmission: (...a: unknown[]) => reviewSubmission(...a),
  setSubmissionPeriod: (...a: unknown[]) => setSubmissionPeriod(...a),
  setAssignmentMark: (...a: unknown[]) => setAssignmentMark(...a),
  setAssignmentPerson: (...a: unknown[]) => setAssignmentPerson(...a),
}));
vi.mock("@/lib/ai-training/remote.server", () => ({ reviewRemote: (...a: unknown[]) => reviewRemote(...a), openRemote: vi.fn() }));
vi.mock("@/lib/ai-training/assignments.server", () => ({ hubToday: () => "2026-12-28" }));
vi.mock("@/lib/ai-training/files.server", () => ({}));
vi.mock("@/lib/meetings/data.server", () => ({ fixtureMode: () => false }));
vi.mock("@/lib/meetings/files.fixture", () => ({ fixtureFiles: () => new Map() }));

const { reviewSubmissionAction, setAssignmentMarkAction, setAssignmentPersonAction, setSubmissionPeriodAction } = await import("./actions");
const ID = "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const OK = { ok: true, value: undefined };
const PERIOD: AssignmentPeriod = { month: "2026-12", half: 0 };

beforeEach(() => {
  refresh.mockReset();
  reviewSubmission.mockReset().mockResolvedValue(OK);
  reviewRemote.mockReset().mockResolvedValue(OK);
  setSubmissionPeriod.mockReset().mockResolvedValue(OK);
  setAssignmentMark.mockReset().mockResolvedValue(OK);
  setAssignmentPerson.mockReset().mockResolvedValue(OK);
});

describe("approving for a period", () => {
  it("saves the review where the work was made, then the period in the Hub", async () => {
    expect(await reviewSubmissionAction({ id: ID, status: "approved", feedback: "", source: "bubbles", period: PERIOD })).toEqual(OK);
    expect(reviewRemote).toHaveBeenCalledWith({ app: "bubbles", id: ID, status: "approved", feedback: "" });
    expect(setSubmissionPeriod).toHaveBeenCalledWith({ app: "bubbles", id: ID, period: PERIOD });
    await reviewSubmissionAction({ id: ID, status: "approved", feedback: "", period: PERIOD });
    expect(setSubmissionPeriod).toHaveBeenLastCalledWith({ app: "hub", id: ID, period: PERIOD });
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
    for (const period of [{ month: "2027-01", half: 0 }, { month: "2026-09", half: 1 }, { month: "2026-12", half: 2 }, { week: "2026-12-22" }, { week: "2027-01-04" }] as AssignmentPeriod[]) {
      expect(await reviewSubmissionAction({ id: ID, status: "approved", feedback: "", period })).toEqual({ ok: false, message: "Unknown assignment period." });
      expect((await setSubmissionPeriodAction({ id: ID, period })).ok).toBe(false);
    }
    expect(reviewSubmission).not.toHaveBeenCalled();
    expect(setSubmissionPeriod).not.toHaveBeenCalled();
  });
});

/* AI Training reviewer, 29 Dec 2026: 'Track extensions under "More time": date requested, new due date and who approved it.' / "weekly tracker" */
describe("giving more time", () => {
  const extension = { requestedOn: "2026-12-14", dueOn: "2026-12-20", approvedBy: " Pat Lee " };
  it("saves the three facts", async () => {
    expect(await setAssignmentMarkAction({ personId: ID, period: PERIOD, state: "extended", extension })).toEqual(OK);
    expect(setAssignmentMark).toHaveBeenCalledWith({ personId: ID, period: PERIOD, state: "extended", extension: { ...extension, approvedBy: "Pat Lee" } });
  });
  it("needs the day it was requested and a later due date", async () => {
    const tryIt = (extra: object) => setAssignmentMarkAction({ personId: ID, period: PERIOD, state: "extended", extension: { ...extension, ...extra } });
    expect(await tryIt({ requestedOn: "" })).toEqual({ ok: false, message: "Choose the day the extra time was requested." });
    expect(await tryIt({ dueOn: "2026-12-15" })).toEqual({ ok: false, message: "The new due date must be after the original one." });
    expect((await setAssignmentMarkAction({ personId: ID, period: PERIOD, state: "extended" })).ok).toBe(false);
    expect(setAssignmentMark).not.toHaveBeenCalled();
  });
});

describe("weekly people", () => {
  it("a week can be marked and chosen for a submission", async () => {
    expect(await setAssignmentPersonAction({ personId: ID, cadence: "week", startDate: "2026-12-07" })).toEqual(OK);
    expect(setAssignmentPerson).toHaveBeenCalledWith({ id: ID, cadence: "week", startDate: "2026-12-07" });
    await setAssignmentMarkAction({ personId: ID, period: { week: "2026-12-21" }, state: "done" });
    expect(setAssignmentMark).toHaveBeenCalledWith({ personId: ID, period: { week: "2026-12-21" }, state: "done" });
    await setSubmissionPeriodAction({ id: ID, period: { week: "2026-12-21" } });
    expect(setSubmissionPeriod).toHaveBeenCalledWith({ app: "hub", id: ID, period: { week: "2026-12-21" } });
  });
});
