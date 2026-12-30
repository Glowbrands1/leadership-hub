import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MEETING_CATALOG, MEETING_KEYS } from "@/lib/meetings/config";
import { MeetingList } from "@/app/meetings/_components/MeetingList";
import { Sidebar } from "./Sidebar";

const MeetingListOnPage = () => <MeetingList meetings={MEETING_KEYS.map((key) => ({ key, ...MEETING_CATALOG[key] }))} />;

// The sidebar's Meetings item opens the meetings list as a pop-up over the page (the owner's request, 15 Nov 2026).
let path = "/";
vi.mock("next/navigation", () => ({ usePathname: () => path }));

const all = MEETING_KEYS.map((key) => ({ key, ...MEETING_CATALOG[key] }));
const load = vi.fn(async () => ({ ok: true as const, meetings: all }));

afterEach(() => {
  cleanup();
  path = "/";
});

async function open() {
  const user = userEvent.setup();
  render(<Sidebar loadMeetings={load} />);
  const link = screen.getByRole("link", { name: "Meetings" });
  await user.click(link);
  const dialog = await screen.findByRole("dialog", { name: "Meetings" });
  await within(dialog).findByRole("searchbox", { name: "Search by title or attendee" });
  return { user, link, dialog };
}

describe("Sidebar Meetings pop-up", () => {
  it("a click opens the meetings list as a modal pop-up, without following the link; the item stays highlighted", async () => {
    render(<Sidebar loadMeetings={load} />);
    const link = screen.getByRole("link", { name: "Meetings" });
    expect(link).toHaveAttribute("href", "/meetings"); // still a link, for new tabs and bookmarks
    let followed = true;
    await act(async () => {
      followed = fireEvent.click(link, { button: 0 });
    });
    expect(followed).toBe(false); // the browser's default (navigation) was prevented
    const dialog = await screen.findByRole("dialog", { name: "Meetings" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(link).toHaveAttribute("aria-expanded", "true");
    expect(link.className).toContain("rail-active");
    // The whole list: search, rows that link to each meeting.
    await within(dialog).findByRole("searchbox", { name: "Search by title or attendee" });
    expect(within(dialog).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(MEETING_KEYS.map((k) => `/meetings/${k}`));
  });

  it("a click with a modifier key follows the link (new tab or window) and opens nothing", () => {
    render(<Sidebar loadMeetings={load} />);
    const followed = fireEvent.click(screen.getByRole("link", { name: "Meetings" }), { button: 0, ctrlKey: true });
    expect(followed).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("puts focus inside, keeps Tab inside, and Esc closes it with focus back on the sidebar link", async () => {
    const { user, link, dialog } = await open();
    await waitFor(() => expect(within(dialog).getByRole("searchbox")).toHaveFocus());
    for (let i = 0; i < 30; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(link).toHaveFocus());
    expect(link).toHaveAttribute("aria-expanded", "false");
  });

  it("the close button and the dimmed background each close it", async () => {
    const { user, dialog } = await open();
    await user.click(within(dialog).getByRole("button", { name: "Close meetings" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("link", { name: "Meetings" }));
    await screen.findByRole("dialog", { name: "Meetings" });
    await user.click(screen.getByTestId("meetings-flyout-backdrop"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a meeting link goes to the meeting and closes the pop-up", async () => {
    const { user, dialog } = await open();
    const row = within(dialog).getByRole("link", { name: MEETING_CATALOG["stc-dm"].name });
    expect(row).toHaveAttribute("href", "/meetings/stc-dm");
    await user.click(row);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("search works inside it", async () => {
    const { user, dialog } = await open();
    await user.type(within(dialog).getByRole("searchbox", { name: "Search by title or attendee" }), "maint");
    expect(within(dialog).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/meetings/maintenance"]);
  });

  it("is compact (the owner's feedback, 15 Nov 2026): search on the header row before ✕, no nested card, and only the page right of the sidebar is dimmed", async () => {
    const { dialog } = await open();
    // Header row: "Meetings", the search, then ✕ — in that order, in one row.
    const header = dialog.querySelector("#meetings-flyout-title")!.parentElement!;
    const search = within(header).getByRole("searchbox", { name: "Search by title or attendee" });
    const close = within(header).getByRole("button", { name: "Close meetings" });
    expect(search.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(dialog).getAllByRole("searchbox")).toHaveLength(1); // the list has no search of its own here
    // The list has no glass card, border or shadow of its own, and tighter padding and rows.
    const section = within(dialog).getByRole("list", { name: "My meetings" }).closest("section")!;
    expect(section.className).not.toMatch(/glass|rounded-3xl|shadow/);
    expect(section.className).toContain("px-4 py-3");
    expect(within(dialog).getAllByRole("listitem").find((li) => li.querySelector("a"))!.className).toContain("py-2");
    expect(within(dialog).getByRole("heading", { name: "My meetings", level: 3 }).parentElement).toContainElement(within(dialog).getByRole("button", { name: "A–Z" }));
    // About 440px wide, as tall as its content (no full-height panel), and the dim and blur leave the sidebar alone.
    expect(dialog.className).toContain("w-[min(440px,");
    expect(dialog.className).not.toMatch(/inset-y-0/);
    expect(dialog.className).toContain("max-h-[calc(100dvh-");
    const dim = screen.getByTestId("meetings-flyout-dim");
    expect(dim.className).toContain("backdrop-blur-sm");
    expect(dim.style.left).toBe(dialog.style.left);
    expect(screen.getByTestId("meetings-flyout-backdrop").className).not.toMatch(/blur|bg-ink/);
  });

  it("the Meetings page keeps its own card and search", () => {
    // Unchanged on /meetings: the list's glass card, with its own search box.
    render(<MeetingListOnPage />);
    expect(screen.getByRole("searchbox", { name: "Search by title or attendee" }).closest("section")!.className).toContain("glass");
  });

  it("says so when the meetings cannot be loaded", async () => {
    const user = userEvent.setup();
    render(<Sidebar loadMeetings={async () => ({ ok: false })} />);
    await user.click(screen.getByRole("link", { name: "Meetings" }));
    expect(await screen.findByText(/could not be loaded just now/)).toBeInTheDocument();
  });
});
