// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IssueFile } from "@/lib/meetings/types";

vi.mock("../files-actions", () => ({ prepareL10Upload: vi.fn(), finishL10Upload: vi.fn(), openL10File: vi.fn(), putFixtureL10File: vi.fn() }));
import { openL10File } from "../files-actions";
import { SharedFiles } from "./SharedFiles";

afterEach(cleanup);

const legacy: IssueFile = { name: "Old plan.pdf", path: "leadership/i3/sample.pdf", size: 1024, uploadedBy: "Maddie" };
const current: IssueFile = { name: "New plan.pdf", path: "leadership/i3/abcdef123456-New_plan.pdf", size: 2048, bucket: "l10-files" };
// An old-app entry whose path happens to have the shape of a hub path (the real Lovable paths are like this).
const lookalike: IssueFile = { name: "L10.docx", path: "leadership/crgn3fpv/n4z62oqa-L10.docx", size: 17034, uploadedBy: "Maddie" };

describe("SharedFiles with an old-app reference", () => {
  it("keeps the name, shows a plain label instead of Open, and lets the entry be unlisted", () => {
    let files = [legacy, current];
    const onChange = vi.fn((fn: (xs: IssueFile[]) => IssueFile[]) => {
      files = fn(files);
    });
    render(<SharedFiles meetingKey="leadership" issueId="i3" files={files} onChange={onChange} />);
    expect(screen.getByText(/Old plan\.pdf/)).toBeTruthy();
    expect(screen.getByTestId("shared-file-legacy").textContent).toBe("Old file from the previous app, attach it again");
    expect(screen.queryByRole("button", { name: "Open Old plan.pdf" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open New plan.pdf" })).toBeTruthy();
    expect(screen.getAllByTestId("shared-file-legacy")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Remove Old plan.pdf" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm remove Old plan.pdf" }));
    expect(files).toEqual([current]);
  });
});

describe("SharedFiles: old entries that look like new ones, and Open that cannot open", () => {
  it("shows the old-file label, not Open, for an old-app entry with a hub-shaped path", () => {
    render(<SharedFiles meetingKey="leadership" issueId="crgn3fpv" files={[lookalike]} onChange={() => {}} />);
    expect(screen.getByTestId("shared-file-legacy").textContent).toBe("Old file from the previous app, attach it again");
    expect(screen.queryByRole("button", { name: "Open L10.docx" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove L10.docx" })).toBeTruthy(); // can still be unlisted
  });

  it("says why when a current file cannot be opened, instead of doing nothing", async () => {
    vi.mocked(openL10File).mockResolvedValueOnce({ ok: false, error: { kind: "missing", message: "This file is listed on the issue, but it has not been copied into the new file storage yet." } });
    render(<SharedFiles meetingKey="leadership" issueId="i3" files={[current]} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Open New plan.pdf" }));
    expect((await screen.findByTestId("shared-files-note")).textContent).toMatch(/not been copied/);
  });

  it("when it opens, keeps a link in case the browser blocked the new tab", async () => {
    vi.mocked(openL10File).mockResolvedValueOnce({ ok: true, data: { kind: "url", url: "https://s.example/get" } });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<SharedFiles meetingKey="leadership" issueId="i3" files={[current]} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Open New plan.pdf" }));
    const note = await screen.findByTestId("shared-files-note");
    expect(note.textContent).toMatch(/may have blocked the new tab/);
    expect(screen.getByRole("link", { name: "Open it here" }).getAttribute("href")).toBe("https://s.example/get");
    expect(open).toHaveBeenCalledWith("https://s.example/get", "_blank", "noopener,noreferrer");
    open.mockRestore();
  });
});
