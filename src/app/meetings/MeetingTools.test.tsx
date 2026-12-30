import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { attendeesOf } from "@/lib/calendar/schedules";
import { effectiveAttendees } from "@/lib/meetings/doc";
import { additionsFrom, removalsFrom } from "@/lib/meetings/removals";
import { rosterFor } from "@/lib/partner/ops";
import { ArchivedMeetings } from "./_components/ArchivedMeetings";
import { MeetingTools } from "./MeetingTools";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("./actions", () => ({ setAttendeeRemovedAction: vi.fn(), setMeetingArchivedAction: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

const ok = () => vi.fn().mockResolvedValue({ ok: true });
function setup(over: Partial<React.ComponentProps<typeof MeetingTools>> = {}) {
  const setRemoved = ok();
  const setArchived = ok();
  render(<MeetingTools meetingKey="hr" meetingName="Test L10" attendees={["Ada One", "Bea Two"]} removed={["Cy Three"]} me="Ada One" isAdmin onlyAccess={[]} setRemoved={setRemoved} setArchived={setArchived} {...over} />);
  return { user: userEvent.setup(), setRemoved, setArchived };
}

describe("MeetingTools", () => {
  it("an admin removes someone after confirming, and adds someone back", async () => {
    const { user, setRemoved } = setup();
    await user.click(screen.getByRole("button", { name: "Attendees" }));
    await user.click(screen.getByRole("button", { name: "Remove Bea Two" }));
    expect(setRemoved).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(setRemoved).toHaveBeenCalledWith("hr", "Bea Two", true));
    await user.click(screen.getByRole("button", { name: "Add Cy Three back" }));
    await waitFor(() => expect(setRemoved).toHaveBeenCalledWith("hr", "Cy Three", false));
    expect(router.push).not.toHaveBeenCalled();
  });

  // Pau, 17 Dec 2026: "the remove button should only be visible for admin".
  it("an attendee who is not a Hub admin sees the names only: no Remove, not even on themselves, no Add back, no Archive", async () => {
    const { user } = setup({ isAdmin: false, onlyAccess: ["Ada One"] });
    await user.click(screen.getByRole("button", { name: "Attendees" }));
    expect(within(screen.getByRole("list", { name: "Attendees" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Ada One (you)", "Bea Two"]);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("an admin can take themselves off and stays on the page", async () => {
    const { user, setRemoved } = setup();
    await user.click(screen.getByRole("button", { name: "Attendees" }));
    await user.click(screen.getByRole("button", { name: "Remove Ada One" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(setRemoved).toHaveBeenCalledWith("hr", "Ada One", true));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("the list is a dropdown: a click elsewhere or Esc closes it", async () => {
    const { user } = setup();
    for (const close of [() => user.click(document.body), () => user.keyboard("{Escape}")]) {
      await user.click(screen.getByRole("button", { name: "Attendees" }));
      expect(screen.getByRole("list", { name: "Attendees" })).toBeInTheDocument();
      await close();
      expect(screen.queryByRole("list", { name: "Attendees" })).toBeNull();
    }
  });

  it("an admin is warned that person loses the whole Hub, can still remove them, and sees no warning for anyone else", async () => {
    const { user, setRemoved } = setup({ onlyAccess: ["Bea Two"] });
    const warning = /lose access to the whole Hub, including AI Training, until a Hub admin adds them back/;
    await user.click(screen.getByRole("button", { name: "Attendees" }));
    await user.click(screen.getByRole("button", { name: "Remove Ada One" }));
    expect(screen.queryByText(warning)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Remove Bea Two" }));
    expect(screen.getByText(warning)).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(setRemoved).toHaveBeenCalledWith("hr", "Bea Two", true));
  });

  it("archives only after confirming, and says so when it is refused", async () => {
    const setArchived = vi.fn().mockResolvedValue({ ok: false, message: "Only a Hub admin can archive or restore a meeting." });
    const { user } = setup({ setArchived });
    await user.click(screen.getByRole("button", { name: "Archive meeting" }));
    expect(setArchived).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Archive meeting" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only a Hub admin");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("the last person has no Remove, and someone not on the list sees nothing", async () => {
    const { user } = setup({ attendees: ["Ada One"], removed: [] });
    await user.click(screen.getByRole("button", { name: "Attendees" }));
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    const { container } = render(<MeetingTools meetingKey="hr" meetingName="T" attendees={["Bea Two"]} removed={[]} me="" isAdmin={false} onlyAccess={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("archived meetings are listed with Restore", async () => {
    const setArchived = ok();
    render(<ArchivedMeetings meetings={[{ key: "crunch", name: "Crunch L10" }]} setArchived={setArchived} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Restore Crunch L10" }));
    expect(setArchived).toHaveBeenCalledWith("crunch", false);
  });
});

it("the calendar and the Ask apps leave out someone who was taken off", () => {
  const removed = removalsFrom([{ meeting_key: "bcs-dm", name: "DJ Wade" }, { meeting_key: 1 }])["bcs-dm"];
  expect(attendeesOf("bcs-dm").attendees).toContain("DJ Wade");
  expect(attendeesOf("bcs-dm", removed).attendees).not.toContain("DJ Wade");
  expect(rosterFor("bcs-dm", removed)!.members.map((m) => m.name)).not.toContain("DJ Wade");
});

// Madeline, 28 Dec 2026: "add/edit/remove users to L10 meetings". Synthetic names.
describe("someone put on a meeting from the People page", () => {
  it("is on every list the meeting shows, after the people in the code, and comes off like anyone else", () => {
    const added = additionsFrom([{ meeting_key: "stc-dm", name: "Newly Added" }, { meeting_key: "stc-dm", name: 3 }])["stc-dm"];
    expect(attendeesOf("stc-dm", [], added).attendees.at(-1)).toBe("Newly Added");
    expect(rosterFor("stc-dm", [], added)?.members.at(-1)).toEqual({ first: "Newly", name: "Newly Added", role: "" });
    const row = effectiveAttendees("stc-dm", [], [], added).at(-1);
    expect(row).toEqual({ id: "att-newly-added", name: "Newly Added", role: "", shared: false, rating: null });
    expect(effectiveAttendees("stc-dm", [{ ...row!, rating: 9 }], [], added).at(-1)?.rating).toBe(9);
    expect(attendeesOf("stc-dm", ["Newly Added"], added).attendees).not.toContain("Newly Added");
  });
});
