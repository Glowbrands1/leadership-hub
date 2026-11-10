import { describe, expect, it } from "vitest";
import { insertMention, splitChatMentions } from "./chat-mentions";

const people = [
  { id: "c", name: "Curt Bowen" },
  { id: "m", name: "Marissa Lempka" },
  { id: "x", name: "Curt" },
];

describe("chat @-mentions", () => {
  it("replaces the typed @query with the full name and a space, and puts the caret after it", () => {
    expect(insertMention("Send @mar a note", { start: 5, query: "mar" }, "Marissa Lempka")).toEqual({ text: "Send @Marissa Lempka a note", caret: 21 });
    expect(insertMention("@cu", { start: 0, query: "cu" }, "Curt Bowen")).toEqual({ text: "@Curt Bowen ", caret: 12 });
  });
  it("finds picked people in a sent message (longest name first), and leaves emails and plain names alone", () => {
    expect(splitChatMentions("Tell @Curt Bowen and @Marissa Lempka.", people)).toEqual([
      { type: "text", text: "Tell " },
      { type: "person", name: "Curt Bowen" },
      { type: "text", text: " and " },
      { type: "person", name: "Marissa Lempka" },
      { type: "text", text: "." },
    ]);
    expect(splitChatMentions("mail curt@suntancity.com or Curt Bowen", people)).toEqual([{ type: "text", text: "mail curt@suntancity.com or Curt Bowen" }]);
    expect(splitChatMentions("hi @Curt", people)).toEqual([{ type: "text", text: "hi " }, { type: "person", name: "Curt" }]);
    expect(splitChatMentions("hi @Someone", [])).toEqual([{ type: "text", text: "hi @Someone" }]);
  });
});
