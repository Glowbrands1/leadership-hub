// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IssueFile } from "@/lib/meetings/types";

vi.mock("../files-actions", () => ({ prepareL10Upload: vi.fn(), finishL10Upload: vi.fn(), openL10File: vi.fn(), putFixtureL10File: vi.fn() }));
import { SharedFiles } from "./SharedFiles";

afterEach(cleanup);

const legacy: IssueFile = { name: "Old plan.pdf", path: "leadership/i3/sample.pdf", size: 1024, uploadedBy: "Maddie" };
const current: IssueFile = { name: "New plan.pdf", path: "leadership/i3/abcdef123456-New_plan.pdf", size: 2048 };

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
