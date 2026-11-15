import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeetingInfo } from "@/lib/meetings/types";
import type { EndFn } from "./_components/Conclude";
import { MeetingView } from "./MeetingView";
import type { SaveFn } from "./useMeetingSync";

// The attachments actions are mocked: this test is about the meeting page handing the attachments component the
// meeting it is in. (jsdom's address is "/", so without the key the component could not tell which meeting it is.)
const prepare = vi.fn();
const finish = vi.fn();
vi.mock("./files-actions", () => ({
  prepareL10Upload: (i: unknown) => prepare(i),
  finishL10Upload: (i: unknown) => finish(i),
  putFixtureL10File: vi.fn().mockResolvedValue({ ok: true, data: null }),
  openL10File: vi.fn(),
}));

const info: MeetingInfo = { key: "stc-dm", name: "STC DM L10", team: "Test", cadence: "Tuesdays", description: "" };
const doc = { issues: [{ id: "i1", title: "Issue with a file", notes: "", resolved: false }], weekEndings: [], scorecard: [], rocks: [], headlines: [], todos: [], attendees: [], cascade: "", vto: {}, seats: [] };

describe("attachments know which meeting they are in", () => {
  beforeEach(() => {
    prepare.mockReset();
    finish.mockReset();
  });

  it("passes the meeting key to the upload and finish steps (not the page address)", async () => {
    prepare.mockResolvedValue({ ok: true, data: { mode: "fixture", path: "stc-dm/i1/abcdef12-notes.pdf", signedUrl: "", contentType: "application/pdf" } });
    finish.mockResolvedValue({ ok: true, data: { name: "notes.pdf", path: "stc-dm/i1/abcdef12-notes.pdf", size: 9, uploadedBy: "x" } });
    const save = vi.fn().mockResolvedValue({ ok: true, version: 4, updatedAt: "2026-11-01T00:00:00Z" });
    const user = userEvent.setup();
    render(<MeetingView info={info} initial={{ version: 3, updatedAt: null, doc }} save={save as unknown as SaveFn} end={vi.fn() as unknown as EndFn} viewer={{ id: "u", label: "u" }} pollMs={0} debounceMs={0} today="2026-11-01" />);
    await user.click(within(screen.getByRole("region", { name: "Agenda" })).getByRole("button", { name: /· IDS/ }) /* the STC DM L10's IDS is "IDS" since its Bloom agenda (15 Nov 2026) */);
    await user.click(screen.getByRole("button", { name: "Issue with a file" }));
    const pdf = new File(["%PDF-1.7 test"], "notes.pdf", { type: "application/pdf" });
    await user.upload(screen.getByTestId("shared-files-input"), pdf);
    await waitFor(() => expect(finish).toHaveBeenCalled());
    expect(prepare.mock.calls[0][0]).toMatchObject({ key: "stc-dm", issueId: "i1", name: "notes.pdf" });
    expect(finish.mock.calls[0][0]).toMatchObject({ key: "stc-dm", issueId: "i1", path: "stc-dm/i1/abcdef12-notes.pdf" });
    // and the new entry is saved in the meeting document
    await waitFor(() => {
      const sent = save.mock.calls.at(-1)![2] as { issues: { files?: { name: string }[] }[] };
      expect(sent.issues[0].files?.map((f) => f.name)).toEqual(["notes.pdf"]);
    });
  });
});
