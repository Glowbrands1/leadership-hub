import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteDraft } from "@/lib/assistant/notes";

const sendNoteAction = vi.fn();
vi.mock("@/app/notifications/actions", () => ({ sendNoteAction: (...a: unknown[]) => sendNoteAction(...a) }));

import { NoteCard } from "./NoteCard";

// Synthetic people only.
const people = [
  { id: "00000000-0000-4000-8000-000000000001", name: "Pat Example" },
  { id: "00000000-0000-4000-8000-000000000002", name: "Sam Sample" },
  { id: "00000000-0000-4000-8000-000000000003", name: "Salome Sample" },
];
const draft = (over: Partial<NoteDraft> = {}): NoteDraft => ({
  status: "draft_not_sent",
  meeting: { key: "leadership", name: "Leadership L10" },
  to: [people[0]],
  unclear: [],
  message: "Please review the sample lease before Tuesday.",
  people,
  ...over,
});
const part = (result: unknown, toolCallId = "toolu_test1") => ({ toolCallId, result, status: { type: "complete" } });

beforeEach(() => {
  sendNoteAction.mockReset();
  window.localStorage.clear();
});

describe("NoteCard: the assistant drafts, the person sends", () => {
  it("shows who it goes to and the note, says nothing is sent yet, and sends only on Send", async () => {
    sendNoteAction.mockResolvedValue({ ok: true, results: [{ id: people[0].id, name: "Pat Example", status: "sent" }] });
    const user = userEvent.setup();
    render(<NoteCard part={part(draft())} />);
    const card = within(screen.getByRole("region", { name: "Note to send" }));
    expect(card.getByText("Hub notification · not sent yet")).toBeInTheDocument();
    expect(card.getByText("Pat Example")).toBeInTheDocument();
    expect(card.getByLabelText("Note")).toHaveValue("Please review the sample lease before Tuesday.");
    expect(sendNoteAction).not.toHaveBeenCalled();
    await user.click(card.getByRole("button", { name: /Send notification/ }));
    expect(sendNoteAction).toHaveBeenCalledWith("leadership", [people[0].id], "Please review the sample lease before Tuesday.", "toolu_test1");
    const sent = within(await screen.findByRole("region", { name: "Note sent" }));
    expect(sent.getByRole("list", { name: "Who got the note" })).toHaveTextContent("Pat ExampleSent");
  });

  it("the person can edit the note and change who gets it (remove, add from the member list)", async () => {
    sendNoteAction.mockResolvedValue({ ok: true, results: [] });
    const user = userEvent.setup();
    render(<NoteCard part={part(draft())} />);
    await user.click(screen.getByRole("button", { name: "Remove Pat Example" }));
    expect(screen.getByRole("button", { name: /Send notification/ })).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: "Add person" }), "Salome Sample");
    await user.selectOptions(screen.getByRole("combobox", { name: "Add person" }), "Sam Sample");
    const note = screen.getByLabelText("Note");
    await user.clear(note);
    await user.type(note, "Edited note");
    await user.click(screen.getByRole("button", { name: "Send to 2 people" }));
    expect(sendNoteAction).toHaveBeenCalledWith("leadership", [people[2].id, people[1].id], "Edited note", "toolu_test1");
  });

  it("asks who is meant when a name matched several people, and says so when it matched nobody", async () => {
    const user = userEvent.setup();
    render(
      <NoteCard
        part={part(draft({ to: [], unclear: [{ asked: "Sample", options: [people[1], people[2]] }, { asked: "Lawrence", options: [] }] }))}
      />,
    );
    expect(screen.getByRole("button", { name: /Send notification/ })).toBeDisabled();
    expect(screen.getByText(/Nobody named/)).toHaveTextContent("Nobody named “Lawrence” is in Leadership L10.");
    await user.click(within(screen.getByRole("group", { name: "Who is Sample?" })).getByRole("button", { name: "Salome Sample" }));
    expect(screen.queryByRole("group", { name: "Who is Sample?" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove Salome Sample" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Send notification/ })).toBeEnabled();
  });

  it("Don't send closes it without sending; both outcomes are remembered when the chat is reopened", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<NoteCard part={part(draft(), "toolu_a")} />);
    await user.click(screen.getByRole("button", { name: "Don’t send" }));
    expect(screen.getByTestId("note-card-dismissed")).toHaveTextContent("Note not sent.");
    expect(sendNoteAction).not.toHaveBeenCalled();
    unmount();
    render(<NoteCard part={part(draft(), "toolu_a")} />);
    expect(await screen.findByTestId("note-card-dismissed")).toBeInTheDocument();
  });

  it("explains a refusal in plain words and lets the person try again", async () => {
    sendNoteAction.mockResolvedValueOnce({ ok: false, reason: "limit" });
    const user = userEvent.setup();
    render(<NoteCard part={part(draft())} />);
    await user.click(screen.getByRole("button", { name: /Send notification/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You've sent the most notes allowed this hour (30).");
    expect(screen.getByRole("button", { name: /Send notification/ })).toBeEnabled();
  });

  it("shows per-person outcomes the database gave (e.g. someone turned notes off)", async () => {
    sendNoteAction.mockResolvedValue({
      ok: true,
      results: [
        { id: people[0].id, name: "Pat Example", status: "sent" },
        { id: people[1].id, name: "Sam Sample", status: "muted" },
      ],
    });
    const user = userEvent.setup();
    render(<NoteCard part={part(draft({ to: [people[0], people[1]] }))} />);
    await user.click(screen.getByRole("button", { name: "Send to 2 people" }));
    const list = within(await screen.findByRole("list", { name: "Who got the note" }));
    expect(list.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Pat ExampleSent", "Sam SampleNot sent: they turned notes off"]);
  });

  it("renders nothing for a tool result that is not a draft", () => {
    const { container } = render(<NoteCard part={part({ error: "The member list could not be read." })} />);
    expect(container).toBeEmptyDOMElement();
  });
});
