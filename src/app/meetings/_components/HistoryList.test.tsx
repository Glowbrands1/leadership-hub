import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { HistoryRow } from "@/lib/meetings/data.server";
import { HistoryList, saverLabel, type HistoryEntry } from "./HistoryList";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const row = (version: number, over: Partial<HistoryRow> = {}): HistoryRow => ({ version, savedAt: "2026-10-26T20:00:00Z", savedByName: "Pat Example", isCurrent: false, isImport: false, source: null, bytes: 100, ...over });
const entries = (): HistoryEntry[] => [
  { row: row(3, { isCurrent: true }), summary: "2 issues added, 1 issue solved", when: "Mon, Oct 26, 2026, 3:00 PM CDT" },
  { row: row(2, { savedByName: null, isImport: true, source: "lovable" }), summary: "", when: "Sun, Oct 25, 2026, 10:00 AM CDT" },
  { row: row(1, { savedByName: null, isImport: true, source: "lovable-starter-data" }), summary: "", when: "Sat, Oct 24, 2026, 10:00 AM CDT" },
];
const restore = vi.fn();
const show = (admin: boolean, olderBefore: number | null = null) =>
  render(<HistoryList meetingKey="leadership" meetingName="Leadership L10" entries={entries()} admin={admin} currentVersion={3} olderBefore={olderBefore} restore={restore} />);

describe("saverLabel", () => {
  it("names the person, the Lovable import, the starter data, or an administrator", () => {
    expect(saverLabel(row(5))).toBe("Saved by Pat Example");
    expect(saverLabel(row(2, { savedByName: null, isImport: true, source: "lovable" }))).toBe("Imported from Lovable");
    expect(saverLabel(row(1, { savedByName: null, isImport: true, source: "lovable-starter-data" }))).toBe("Starter data from Lovable");
    expect(saverLabel(row(7, { savedByName: null }))).toBe("Saved by an administrator or the system");
  });
});

describe("HistoryList", () => {
  it("lists versions newest first with version, Central time, who, and what changed", () => {
    show(false);
    const items = within(screen.getByRole("list", { name: "Saved versions" })).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("h2")?.textContent)).toEqual(["Version 3Current", "Version 2", "Version 1"]);
    const v3 = within(screen.getByRole("region", { name: "Version 3" }));
    expect(v3.getByText("Mon, Oct 26, 2026, 3:00 PM CDT")).toBeInTheDocument();
    expect(v3.getByText("Saved by Pat Example")).toBeInTheDocument();
    expect(v3.getByTestId("change-summary")).toHaveTextContent("2 issues added, 1 issue solved");
    expect(within(screen.getByRole("region", { name: "Version 2" })).getByText("Imported from Lovable")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Version 1" })).getByText("Starter data from Lovable")).toBeInTheDocument();
  });
  it("View links to the read-only version; the current version links to the live meeting", () => {
    show(false);
    expect(screen.getByRole("link", { name: "View version 2" })).toHaveAttribute("href", "/meetings/leadership/history/2");
    expect(screen.queryByRole("link", { name: "View version 3" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open the live meeting" })).toHaveAttribute("href", "/meetings/leadership");
  });
  it("only hub admins are offered Restore, and never on the current version", () => {
    const { unmount } = show(false);
    expect(screen.queryByRole("button", { name: /Restore/ })).toBeNull();
    unmount();
    show(true);
    expect(screen.getAllByRole("button", { name: /^Restore version/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Restore version 2", "Restore version 1"]);
  });
  it("offers older versions when there are more", () => {
    show(false, 1);
    expect(screen.getByRole("link", { name: "Older versions →" })).toHaveAttribute("href", "/meetings/leadership/history?before=1");
  });
});

describe("Restore confirm", () => {
  it("states what will be replaced, does nothing until confirmed, and can be cancelled", async () => {
    restore.mockReset();
    restore.mockResolvedValue({ ok: true, version: 4 });
    const user = userEvent.setup();
    show(true);
    await user.click(screen.getByRole("button", { name: "Restore version 2" }));
    const dialog = within(screen.getByRole("dialog", { name: "Restore version 2?" }));
    expect(dialog.getByText(/replaces everything in the Leadership L10 \(currently version 3\)/)).toBeInTheDocument();
    expect(dialog.getByText(/Version 3 is not deleted: it stays in the history, and the restore is saved as a new version/)).toBeInTheDocument();
    expect(restore).not.toHaveBeenCalled();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(restore).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Restore version 2" }));
    await user.click(screen.getByRole("button", { name: "Yes, restore version 2" }));
    expect(restore).toHaveBeenCalledWith("leadership", 2);
    expect(await screen.findByText("Restored. It is now version 4.")).toBeInTheDocument();
  });
  it("shows the reason when a restore is refused", async () => {
    restore.mockReset();
    restore.mockResolvedValue({ ok: false, message: "Someone saved the meeting just now. Reload the history and try again." });
    const user = userEvent.setup();
    show(true);
    await user.click(screen.getByRole("button", { name: "Restore version 1" }));
    await user.click(screen.getByRole("button", { name: "Yes, restore version 1" }));
    expect(await screen.findByText(/Someone saved the meeting just now/)).toBeInTheDocument();
  });
  it("Escape closes the dialog", async () => {
    const user = userEvent.setup();
    show(true);
    await user.click(screen.getByRole("button", { name: "Restore version 2" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
