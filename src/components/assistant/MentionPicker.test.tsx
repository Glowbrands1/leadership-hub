import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ChatMentionText, useMentionPicker } from "./MentionPicker";

const people = [
  { id: "1", name: "Curran Barrett" },
  { id: "2", name: "Marina Lowe" },
  { id: "3", name: "Madison Pryor" },
];

/** A plain chat box using the picker the same way the assistant's composer does; Enter "sends" when not picking. */
function Box({ onSend }: { onSend: (t: string) => void }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const m = useMentionPicker({ people, text, setText, inputRef: ref });
  return (
    <>
      <textarea
        ref={ref}
        aria-label="Message"
        value={text}
        {...m.inputProps}
        onChange={(e) => {
          setText(e.target.value);
          m.inputProps.onChange(e);
        }}
        onKeyDown={(e) => {
          m.inputProps.onKeyDown(e);
          if (!e.defaultPrevented && e.key === "Enter") {
            e.preventDefault();
            onSend(text);
          }
        }}
      />
      {m.list}
    </>
  );
}

describe("chat @-picker", () => {
  it("typing @ offers teammates, filtered as you type; Enter picks the highlighted one instead of sending", async () => {
    const onSend = vi.fn();
    const user = userEvent.setup();
    render(<Box onSend={onSend} />);
    const box = screen.getByLabelText("Message");
    await user.type(box, "Send @");
    expect(within(screen.getByRole("listbox", { name: "People you can mention" })).getAllByRole("option").map((o) => o.textContent)).toEqual(["Curran Barrett", "Marina Lowe", "Madison Pryor"]);
    await user.type(box, "ma");
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Marina Lowe", "Madison Pryor"]);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(box).toHaveValue("Send @Madison Pryor ");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
    // With the list closed, Enter sends as before.
    await user.type(box, "a note{Enter}");
    expect(onSend).toHaveBeenCalledWith("Send @Madison Pryor a note");
  });

  it("a click or tap picks; Escape closes without picking; no list for a plain email", async () => {
    const user = userEvent.setup();
    render(<Box onSend={vi.fn()} />);
    const box = screen.getByLabelText("Message");
    await user.type(box, "@cu");
    await user.pointer({ keys: "[MouseLeft>]", target: screen.getByRole("option", { name: "Curran Barrett" }) });
    expect(box).toHaveValue("@Curran Barrett ");
    await user.type(box, "and @ma");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box).toHaveValue("@Curran Barrett and @ma");
    await user.clear(box);
    await user.type(box, "curran@suntancity");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("shows picked people in a sent message as name chips", () => {
    render(<p>{ChatMentionText({ text: "Send @Curran Barrett a note", people })}</p>);
    expect(screen.getByText("@Curran Barrett")).toHaveAttribute("data-mention");
  });
});

describe("chat @-picker before the people have loaded", () => {
  function Late({ people }: { people: { id: string; name: string }[] }) {
    const [text, setText] = useState("");
    const ref = useRef<HTMLTextAreaElement>(null);
    const m = useMentionPicker({ people, text, setText, inputRef: ref });
    return (
      <>
        <textarea ref={ref} aria-label="Message" value={text} {...m.inputProps} onChange={(e) => (setText(e.target.value), m.inputProps.onChange(e))} />
        {m.list}
      </>
    );
  }
  it("an @ typed straight away opens the list as soon as the people arrive", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Late people={[]} />);
    await user.type(screen.getByLabelText("Message"), "@cu");
    expect(screen.queryByRole("listbox")).toBeNull();
    rerender(<Late people={people} />);
    expect(within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Curran Barrett"]);
  });
});
