import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { answerText, lastQuestion, toRpcArgs } from "./question-log";

const user = (id: string, parts: UIMessage["parts"]): UIMessage => ({ id, role: "user", parts });

describe("question log", () => {
  it("takes the last user message's text and file names (never the file data)", () => {
    const messages: UIMessage[] = [
      user("1", [{ type: "text", text: "old question" }]),
      { id: "2", role: "assistant", parts: [{ type: "text", text: "old answer" }] },
      user("3", [
        { type: "file", mediaType: "image/jpeg", url: "data:image/jpeg;base64,AAAA", filename: "lease.png" },
        { type: "text", text: "  What does this lease say?  " },
      ]),
    ];
    expect(lastQuestion(messages)).toEqual({ question: "What does this lease say?", attachments: ["lease.png"] });
    expect(JSON.stringify(lastQuestion(messages))).not.toContain("base64");
  });
  it("joins the answer text of every step and skips empty steps", () => {
    expect(answerText([{ text: "" }, { text: "Bottom line: yes." }, { text: " Details. " }])).toBe("Bottom line: yes.\n\nDetails.");
  });
  it("labels a file-only question and rounds seconds", () => {
    const args = toRpcArgs({ question: "", attachments: ["a.pdf"], answer: null, outcome: "error", error: "x", deep: true, model: "m", page: "/", regenerated: false, seconds: 12.345 });
    expect(args.p_question).toBe("(attachment only)");
    expect(args.p_seconds).toBe(12.3);
  });
});
