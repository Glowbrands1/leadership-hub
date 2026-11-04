import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { makeToken } from "@/lib/mentions/mentions";
import { MentionField, MentionRoster, MentionText } from "./Mentions";

const PAT = { id: "00000000-0000-4000-8000-0000000000a1", name: "Pat Example" };
const SAM = { id: "00000000-0000-4000-8000-0000000000a2", name: "Sam Sample" };
const people = [PAT, SAM];

function Harness({ initial = "", multiline = false, onEnter, roster = people }: { initial?: string; multiline?: boolean; onEnter?: () => void; roster?: typeof people }) {
  const [v, setV] = useState(initial);
  return (
    <>
      <MentionField aria-label="Note" value={v} onChange={setV} multiline={multiline} people={roster} onKeyDown={(e) => e.key === "Enter" && onEnter?.()} />
      <div data-testid="stored">{v}</div>
    </>
  );
}
const stored = () => screen.getByTestId("stored").textContent;

describe("MentionField", () => {
  it("opens a listbox of people on @, filters as you type, and stores a token when one is picked", async () => {
    render(<Harness />);
    const field = screen.getByRole("combobox", { name: "Note" });
    await userEvent.type(field, "ask @sa");
    const list = screen.getByRole("listbox", { name: "People you can mention" });
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["Sam Sample"]);
    expect(screen.getByRole("status").textContent).toBe("1 person matches");
    await userEvent.click(within(list).getByRole("option", { name: "Sam Sample" }));
    expect(stored()).toBe(`ask ${makeToken(SAM)} `);
    expect((field as HTMLInputElement).value).toBe("ask @Sam Sample ");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
  it("works with the keyboard: arrows move, Enter picks, Escape closes", async () => {
    render(<Harness />);
    const field = screen.getByRole("combobox", { name: "Note" });
    await userEvent.type(field, "@");
    expect(field.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("2 people match");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(field.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[1].id);
    expect(screen.getAllByRole("option")[1].getAttribute("aria-selected")).toBe("true");
    await userEvent.keyboard("{Enter}");
    expect(stored()).toBe(`${makeToken(SAM)} `);
    await userEvent.type(field, "@");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(stored()).toBe(`${makeToken(SAM)} @`);
  });
  it("leaves a plain Enter alone (nothing highlighted), so 'add this to-do' behaves as before", async () => {
    const onEnter = vi.fn();
    render(<Harness onEnter={onEnter} />);
    await userEvent.type(screen.getByRole("combobox", { name: "Note" }), "fix the leak @Marissa{Enter}");
    expect(onEnter).toHaveBeenCalledOnce();
    expect(stored()).toBe("fix the leak @Marissa");
  });
  it("a typed name never becomes a token", async () => {
    render(<Harness />);
    await userEvent.type(screen.getByRole("combobox", { name: "Note" }), "hi @Pat Example, ok");
    expect(stored()).toBe("hi @Pat Example, ok");
  });
  it("shows a stored token as a plain @Name while editing and keeps the token when the text around it changes", async () => {
    render(<Harness initial={`hello ${makeToken(PAT)} there`} multiline />);
    const field = screen.getByRole("combobox", { name: "Note" }) as HTMLTextAreaElement;
    expect(field.value).toBe("hello @Pat Example there");
    await userEvent.type(field, "!");
    expect(stored()).toBe(`hello ${makeToken(PAT)} there!`);
  });
  it("is a plain field with no roster, and old text with tokens is not changed by opening it", async () => {
    render(<Harness roster={[]} initial={`x ${makeToken(PAT)}`} />);
    const field = screen.getByRole("textbox", { name: "Note" }) as HTMLInputElement;
    expect(field.value).toBe(`x ${makeToken(PAT)}`);
    await userEvent.type(field, " @");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("MentionText", () => {
  it("shows the roster's name as a chip, ignoring the name written in the token", () => {
    const { container } = render(<MentionText people={people} text={`hi @[The CEO|${PAT.id}] ok`} />);
    expect(container.querySelector("[data-mention]")?.textContent).toBe("@Pat Example");
    expect(container.textContent).toBe("hi @Pat Example ok");
    expect(container.textContent).not.toContain("CEO");
  });
  it("renders an unknown id as plain text, with no chip, and markup as text", () => {
    const { container } = render(<MentionText people={people} text={`<b>x</b> @[Ghost|00000000-0000-4000-8000-00000000ffff]`} />);
    expect(container.querySelector("[data-mention]")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toBe("<b>x</b> @Unknown person");
  });
  it("takes the roster from the meeting when none is given", () => {
    const { container } = render(
      <MentionRoster value={people}>
        <MentionText text={makeToken(SAM)} />
      </MentionRoster>,
    );
    expect(container.querySelector("[data-mention]")?.textContent).toBe("@Sam Sample");
  });
});

describe("read-only meeting view", () => {
  it("shows chips for mentions and an inert field with no picker inside a disabled fieldset", async () => {
    render(
      <MentionRoster value={people}>
        <fieldset disabled>
          <MentionField aria-label="Note" value={`hi ${makeToken(PAT)}`} onChange={() => {}} />
        </fieldset>
        <p data-testid="read">
          <MentionText text={`hi ${makeToken(PAT)}`} />
        </p>
      </MentionRoster>,
    );
    const field = screen.getByRole("combobox", { name: "Note" }) as HTMLInputElement;
    expect(field.matches(":disabled")).toBe(true);
    await userEvent.type(field, "@");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByTestId("read").querySelector("[data-mention]")?.textContent).toBe("@Pat Example");
  });

  it("draws the list in its own layer on the page, so a box with hidden overflow around the field cannot cut the names off", async () => {
    render(
      <div style={{ overflow: "hidden", height: 40 }} data-testid="clip">
        <Harness />
      </div>,
    );
    await userEvent.type(screen.getByRole("combobox", { name: "Note" }), "@");
    const list = screen.getByRole("listbox", { name: "People you can mention" });
    expect(list.parentElement).toBe(document.body);
    expect(screen.getByTestId("clip").contains(list)).toBe(false);
    expect(within(list).getAllByRole("option")).toHaveLength(2);
  });
});
