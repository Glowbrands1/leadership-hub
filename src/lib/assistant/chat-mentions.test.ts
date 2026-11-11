import { describe, expect, it } from "vitest";
import { insertMention, splitChatMentions } from "./chat-mentions";

const people = [
  { id: "c", name: "Curran Barrett" },
  { id: "m", name: "Marina Lowe" },
  { id: "x", name: "Curran" },
];

describe("chat @-mentions", () => {
  it("replaces the typed @query with the full name and a space, and puts the caret after it", () => {
    expect(insertMention("Send @mar a note", { start: 5, query: "mar" }, "Marina Lowe")).toEqual({ text: "Send @Marina Lowe a note", caret: 18 });
    expect(insertMention("@cu", { start: 0, query: "cu" }, "Curran Barrett")).toEqual({ text: "@Curran Barrett ", caret: 16 });
  });
  it("finds picked people in a sent message (longest name first), and leaves emails and plain names alone", () => {
    expect(splitChatMentions("Tell @Curran Barrett and @Marina Lowe.", people)).toEqual([
      { type: "text", text: "Tell " },
      { type: "person", name: "Curran Barrett" },
      { type: "text", text: " and " },
      { type: "person", name: "Marina Lowe" },
      { type: "text", text: "." },
    ]);
    expect(splitChatMentions("mail curran@suntancity.com or Curran Barrett", people)).toEqual([{ type: "text", text: "mail curran@suntancity.com or Curran Barrett" }]);
    expect(splitChatMentions("hi @Curran", people)).toEqual([{ type: "text", text: "hi " }, { type: "person", name: "Curran" }]);
    expect(splitChatMentions("hi @Someone", [])).toEqual([{ type: "text", text: "hi @Someone" }]);
  });
});
