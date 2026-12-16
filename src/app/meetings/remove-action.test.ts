import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ admin: false, set: vi.fn() }));
vi.mock("@/lib/meetings/data.server", () => ({ viewerIsHubAdmin: async () => db.admin, setAttendeeRemoved: db.set }));
vi.mock("@/lib/meetings/send-issue", () => ({ sendIssue: vi.fn() }));
import { setAttendeeRemovedAction } from "./actions";

beforeEach(() => db.set.mockReset().mockResolvedValue({ ok: true }));

it("only a Hub admin changes who is on a meeting, even when the page is bypassed", async () => {
  db.admin = false;
  expect(await setAttendeeRemovedAction("hr", "Ada One", true)).toMatchObject({ ok: false });
  expect(db.set).not.toHaveBeenCalled();
  db.admin = true;
  expect(await setAttendeeRemovedAction("hr", "Ada One", true)).toEqual({ ok: true });
});
