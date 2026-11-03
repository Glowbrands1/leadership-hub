"use client";

import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Card, CardTitle, cx, inputClass } from "@/components/ui";

type Assistant = "Sunny" | "Bubbles";
interface Message {
  from: "you" | Assistant;
  text: string;
}

const BUBBLES_TOPICS = /\b(soap|soaps|store|stores|product|products|inventory|scent|bubbles)\b/i;

/** Sunny handles operations; Bubbles handles soap, stores and products. */
export function routeQuestion(question: string, preferred?: Assistant): Assistant {
  if (preferred) return preferred;
  return BUBBLES_TOPICS.test(question) ? "Bubbles" : "Sunny";
}

const URLS: Record<Assistant, string | undefined> = {
  Sunny: process.env.NEXT_PUBLIC_ASK_SUNNY_URL,
  Bubbles: process.env.NEXT_PUBLIC_ASK_BUBBLES_URL,
};

function reply(assistant: Assistant): string {
  return URLS[assistant]
    ? `${assistant} runs in its own app — use the Ask ${assistant} button to continue this question there.`
    : `${assistant} isn't connected to this preview yet. Once Leadership Hub is linked to Ask ${assistant}, answers will appear here.`;
}

/** Offline fallback for the floating Leadership Assistant when no API key is configured. */
export function offlineAnswer(question: string): string {
  const assistant = routeQuestion(question);
  return `The Leadership Assistant isn't configured for this deployment yet, so I can't reason about that here. ${reply(assistant)}`;
}

export function AssistantPanel() {
  const params = useSearchParams();
  const param = params.get("assistant");
  const preferred: Assistant | undefined = param === "sunny" ? "Sunny" : param === "bubbles" ? "Bubbles" : undefined;

  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);

  function send(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const assistant = routeQuestion(text, preferred);
    setMessages((m) => [...m, { from: "you", text }, { from: assistant, text: reply(assistant) }]);
    setDraft("");
  }

  return (
    <Card id="assistant" aria-label="Assistant" className="flex scroll-mt-6 flex-col gap-2.5">
      <CardTitle>Ask Sunny · Ask Bubbles</CardTitle>
      <div className={cx("glass-tile bg-sunny/70 px-3.5 py-2.5 text-sm", preferred === "Sunny" && "ring-2 ring-gold")}>
        Sunny: Ask about operations, forms, reports or L10.
      </div>
      <div className={cx("glass-tile px-3.5 py-2.5 text-sm", preferred === "Bubbles" && "ring-2 ring-nav-border")}>
        Bubbles: Ask about soap, stores or products.
      </div>
      {messages.length > 0 && (
        <ol aria-label="Conversation" aria-live="polite" className="m-0 flex max-h-56 list-none flex-col gap-2 overflow-y-auto p-0">
          {messages.map((m, i) => (
            <li
              key={i}
              className={cx(
                "max-w-[90%] px-3.5 py-2 text-sm",
                m.from === "you"
                  ? "self-end rounded-2xl rounded-br-md bg-ink/90 text-white"
                  : cx("glass-tile rounded-bl-md", m.from === "Sunny" && "bg-sunny/70"),
              )}
            >
              {m.from !== "you" && <span className="font-semibold">{m.from}: </span>}
              {m.text}
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={send} className="mt-auto flex gap-2">
        <label htmlFor="assistant-input" className="sr-only">
          Message
        </label>
        <input
          id="assistant-input"
          name="message"
          autoComplete="off"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={preferred ? `Ask ${preferred} a question` : "Ask a question"}
          className={cx(inputClass, "flex-1")}
        />
        <Button type="submit" variant="primary">
          Send
        </Button>
      </form>
    </Card>
  );
}
