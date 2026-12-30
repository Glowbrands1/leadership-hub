import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ approve: vi.fn(), skip: vi.fn(), edit: vi.fn(), undo: vi.fn(), load: vi.fn(), auto: vi.fn() }));
vi.mock("./actions", () => ({ approveAction: api.approve, skipAction: api.skip, editAction: api.edit, undoAction: api.undo, autoApproveAction: api.auto, loadApprovalsAction: api.load }));
import { Sidebar } from "@/components/Sidebar";
import type { HistoryItem, PendingItem } from "@/lib/brain/approvals";
import { Approvals } from "./Approvals";

const item = (id: string, change: Partial<PendingItem> = {}): PendingItem => ({ id, department: "Marketing", kind: "skill", title: `T-${id}`, author: "Ann", at: null, steps: ["Step one"], text: `text ${id}`, summary: "", ...change });
const past = (id: string, action: string): HistoryItem => ({ id: `act_${id}`, action, department: "SOPs", actor: "Curt Bowen", message: `H-${id}`, at: null, undone: false, undoneBy: null });
let brain: { ok: true; pending: PendingItem[]; auto: { department: string; on: boolean | null }[]; history: HistoryItem[]; historyError: null };
const decided = (id: string) => {
  brain = { ...brain, pending: brain.pending.filter((p) => p.id !== id), history: [past(id, "approve"), ...brain.history] };
};
const user = userEvent.setup();

beforeEach(() => {
  brain = { ok: true, pending: [item("a"), item("b"), item("c", { department: "SOPs", kind: "note", steps: [], text: "", summary: "Only a summary" })], auto: [{ department: "Marketing", on: false }, { department: "SOPs", on: true }, { department: "Maintenance", on: null }], history: [past("u", "undo"), past("h", "skip"), past("g", "approve")], historyError: null };
  Object.values(api).forEach((f) => f.mockReset());
  api.load.mockImplementation(async () => brain);
  for (const f of [api.approve, api.skip, api.edit]) f.mockImplementation(async (id: string) => (decided(id), { ok: true }));
});

it("shows cards by department, with the steps or text and where each came from", () => {
  render(<Approvals initial={brain} />);
  const marketing = within(screen.getByRole("region", { name: "Marketing" }));
  expect(marketing.getAllByText("Step one")).toHaveLength(2);
  expect(marketing.getAllByText(/Skill · Marketing · From Ann/)).toHaveLength(2);
  expect(screen.getByText("Only a summary")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Edit T-c" })).toBeDisabled();
});

it("approves, then shows the list as the brain now has it", async () => {
  render(<Approvals initial={brain} />);
  await user.click(screen.getByRole("button", { name: "Approve T-a" }));
  expect(api.approve).toHaveBeenCalledWith("a");
  expect(screen.queryByRole("button", { name: "Approve T-a" })).toBeNull();
  expect(screen.getByText("2 waiting.")).toBeInTheDocument();
});

it("says so when the brain answers yes but the item is still waiting", async () => {
  api.approve.mockResolvedValue({ ok: true });
  render(<Approvals initial={brain} />);
  await user.click(screen.getByRole("button", { name: "Approve T-a" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("did not take that decision");
});

it("edit starts from the full text; skip can carry a reason", async () => {
  render(<Approvals initial={brain} />);
  await user.click(screen.getByRole("button", { name: "Edit T-a" }));
  await user.type(screen.getByLabelText("Text"), " more");
  await user.click(screen.getByRole("button", { name: "Save & approve" }));
  expect(api.edit).toHaveBeenCalledWith("a", "text a", "text a more");
  await user.click(screen.getByRole("button", { name: "Skip T-b" }));
  await user.type(screen.getByLabelText("Reason (optional)"), "dup");
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Skip" }));
  expect(api.skip).toHaveBeenCalledWith("b", "dup");
});

it("a failed edit keeps the person's text", async () => {
  api.edit.mockResolvedValue({ ok: false, message: "Changed." });
  render(<Approvals initial={brain} />);
  await user.click(screen.getByRole("button", { name: "Edit T-a" }));
  await user.type(screen.getByLabelText("Text"), "!");
  await user.click(screen.getByRole("button", { name: "Save & approve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Changed.");
  expect(screen.getByLabelText("Text")).toHaveValue("text a!");
});

it("approve all asks first, covers only that department, and stops at a failure", async () => {
  render(<Approvals initial={brain} />);
  await user.click(screen.getByRole("button", { name: "Approve all in Marketing" }));
  expect(api.approve).not.toHaveBeenCalled();
  api.approve.mockImplementation(async (id: string) => (id === "b" ? { ok: false, message: "Down." } : (decided(id), { ok: true })));
  await user.click(screen.getByRole("button", { name: "Approve 2" }));
  expect(api.approve.mock.calls).toEqual([["a"], ["b"]]);
  expect(await screen.findByRole("alert")).toHaveTextContent("1 of 2 done, then it stopped. Down.");
});

it("undo is only on the last action, and putting it back in the list is success", async () => {
  api.undo.mockImplementation(async () => {
    brain = { ...brain, pending: [...brain.pending, item("h")], history: brain.history.map((h) => (h.id === "act_h" ? { ...h, undone: true, undoneBy: "Curt Bowen" } : h)) };
    return { ok: true };
  });
  render(<Approvals initial={brain} />);
  await user.click(screen.getByRole("button", { name: "Undo" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText(/H-h/)).toBeInTheDocument();
  await user.click(dialog.getByRole("button", { name: "Undo" }));
  expect(api.undo).toHaveBeenCalledWith("act_h");
  expect(await screen.findByText("Undone.")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("auto-approve: on asks first, off does not, and an unknown state says so", async () => {
  api.auto.mockImplementation(async (department: string, on: boolean) => {
    brain = { ...brain, auto: brain.auto.map((a) => (a.department === department ? { ...a, on } : a)) };
    return { ok: true };
  });
  render(<Approvals initial={brain} />);
  const sw = (d: string) => within(screen.getByRole("group", { name: `Auto-approve for ${d}` }));
  expect(sw("SOPs").getByRole("button", { name: "On" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText(/No change on record/)).toBeInTheDocument();
  await user.click(sw("SOPs").getByRole("button", { name: "Off" }));
  expect(api.auto).toHaveBeenLastCalledWith("SOPs", false);
  await user.click(sw("Marketing").getByRole("button", { name: "On" }));
  expect(api.auto).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Turn on" }));
  expect(api.auto).toHaveBeenLastCalledWith("Marketing", true);
  expect(await screen.findByText("Auto-approve is on for Marketing.")).toBeInTheDocument();
});

it("reads the list again on coming back to the tab", async () => {
  render(<Approvals initial={brain} />);
  decided("a");
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(screen.getByText("2 waiting.")).toBeInTheDocument());
});

it("the sidebar shows Approvals with its count, only to those allowed", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ count: 42 }))));
  const { unmount } = render(<Sidebar showBrain />);
  expect(screen.queryByRole("link", { name: /Approvals/ })).toBeNull();
  unmount();
  render(<Sidebar showBrain showApprovals />);
  expect(await screen.findByRole("link", { name: /Approvals\s*42/ })).toHaveAttribute("href", "/admin/brain/approvals");
  vi.unstubAllGlobals();
});
