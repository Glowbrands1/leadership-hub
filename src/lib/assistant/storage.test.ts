import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it } from "vitest";
import { chatTitle, currentChatId, deleteFromHistory, listHistory, loadConversation, openFromHistory, saveConversation, saveToHistory, startNewChat } from "./storage";

const msg = (role: "user" | "assistant", text: string, id = `${role}-${text}`): UIMessage => ({ id, role, parts: [{ type: "text", text }] });

describe("chat history", () => {
  beforeEach(() => window.localStorage.clear());

  it("titles a chat from the first question", () => {
    expect(chatTitle([msg("user", "Which leases   have notice dates soon?"), msg("assistant", "x")])).toBe("Which leases have notice dates soon?");
    expect(chatTitle([])).toBe("New chat");
    expect(chatTitle([msg("user", "a".repeat(100))])).toHaveLength(68);
  });

  it("saves, lists newest first, reopens and deletes", () => {
    const a = currentChatId();
    expect(currentChatId()).toBe(a);
    saveToHistory(a, [msg("user", "first chat"), msg("assistant", "ok")], "local", new Date("2026-11-01T10:00:00Z"));
    const b = startNewChat();
    expect(b).not.toBe(a);
    expect(loadConversation()).toEqual([]);
    saveToHistory(b, [msg("user", "second chat")], "local", new Date("2026-11-02T10:00:00Z"));
    expect(listHistory().map((c) => [c.title, c.count])).toEqual([["second chat", 1], ["first chat", 2]]);

    expect(openFromHistory(a)).toBe(true);
    expect(currentChatId()).toBe(a);
    expect(loadConversation().map((m) => m.id)).toEqual(["user-first chat", "assistant-ok"]);

    deleteFromHistory(a);
    expect(listHistory().map((c) => c.title)).toEqual(["second chat"]);
    expect(currentChatId()).not.toBe(a); // deleting the chat on screen starts a fresh one
    expect(openFromHistory("missing")).toBe(false);
  });

  it("updating a chat moves it to the top instead of duplicating it", () => {
    saveToHistory("x", [msg("user", "x")], "local", new Date("2026-11-01T00:00:00Z"));
    saveToHistory("y", [msg("user", "y")], "local", new Date("2026-11-02T00:00:00Z"));
    saveToHistory("x", [msg("user", "x"), msg("assistant", "more")], "local", new Date("2026-11-03T00:00:00Z"));
    expect(listHistory().map((c) => c.id)).toEqual(["x", "y"]);
  });

  it("chats with no question are not saved, and attachments are not stored", () => {
    saveToHistory("e", [msg("assistant", "hello")]);
    expect(listHistory()).toEqual([]);
    const withFile: UIMessage = { id: "f", role: "user", parts: [{ type: "text", text: "see file" }, { type: "file", mediaType: "application/pdf", url: "data:application/pdf;base64,AAAA" }] };
    saveToHistory("f", [withFile]);
    openFromHistory("f");
    expect(JSON.stringify(loadConversation())).not.toContain("base64");
  });

  it("the current conversation still saves on its own", () => {
    saveConversation([msg("user", "hi")]);
    expect(loadConversation()).toHaveLength(1);
  });
});

describe("a reopened chat with an attachment (its bytes were not stored)", () => {
  it("is saved without the data URL, and its next send carries a note in place of the file, so the route does not refuse it", async () => {
    const { saveConversation, loadConversation, withoutDroppedFiles } = await import("./storage");
    saveConversation([{ id: "u", role: "user", parts: [{ type: "text", text: "Read this" }, { type: "file", mediaType: "application/pdf", url: "data:application/pdf;base64,QUJD", filename: "Plan.pdf" }] }]);
    const [reopened] = loadConversation();
    expect(reopened.parts[1]).toMatchObject({ type: "file", url: "" });
    expect(withoutDroppedFiles(reopened).parts).toEqual([
      { type: "text", text: "Read this" },
      { type: "text", text: "[Attached earlier: Plan.pdf. Its contents are no longer available in this saved chat.]" },
    ]);
    // A message whose files are all present is untouched.
    const live = { id: "v", role: "user" as const, parts: [{ type: "file" as const, mediaType: "application/pdf", url: "data:application/pdf;base64,QUJD", filename: "Plan.pdf" }] };
    expect(withoutDroppedFiles(live)).toBe(live);
  });
});
