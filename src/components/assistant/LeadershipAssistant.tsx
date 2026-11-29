"use client";

import { AssistantRuntimeProvider, useAui } from "@assistant-ui/react";
import { AssistantChatTransport, useChatRuntime } from "@assistant-ui/react-ai-sdk";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { offlineAnswer } from "@/app/_home/AssistantPanel";
import { currentChatId, deleteFromHistory, listHistory, loadConversation, openFromHistory, saveConversation, saveToHistory, startNewChat, type ChatSummary } from "@/lib/assistant/storage";
import { cx, inputClass } from "@/components/ui";
import { ArtifactContext, type ArtifactDoc } from "./artifact-context";
import { ArtifactPane } from "./ArtifactPane";
import { assistantAttachmentAdapter } from "./attachments";
import { CloseIcon, CollapseIcon, ExpandIcon, HistoryIcon, PlusIcon, SendIcon, SparkleIcon } from "./icons";
import { Thread } from "./Thread";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze";
const headerButton = cx("inline-flex size-11 items-center justify-center rounded-xl text-ink hover:bg-white/70", focusRing);
const DEEP_KEY = "lh-assistant:deep";
const WIDE_KEY = "lh-assistant:wide";

export interface AssistantContext {
  pathname: string;
  location?: string;
}

function readDeep() {
  try {
    return window.localStorage.getItem(DEEP_KEY) === "1";
  } catch {
    return false;
  }
}

/** Opens expanded unless the person chose the narrow panel before (tables are cramped at 420 px). */
function readWide() {
  try {
    return window.localStorage.getItem(WIDE_KEY) !== "0";
  } catch {
    return true;
  }
}

/* ── Online chat (assistant-ui runtime → /api/assistant) ───── */

function OnlineChat({ context, deep, onDeepChange, artifact, onNewChat }: { context: AssistantContext; deep: boolean; onDeepChange: (v: boolean) => void; artifact: ReturnType<typeof useArtifactState>; onNewChat: (fn: () => void) => void }) {
  const ref = useRef({ context, deep });
  useEffect(() => {
    ref.current = { context, deep };
  });
  const [sessionId] = useState(() => crypto.randomUUID().slice(0, 12));
  const [initial] = useState(() => loadConversation());
  const [chatId] = useState(() => currentChatId());
  // `body` is read lazily at send time, so the ref always holds the latest page context and Deep think state.
  /* eslint-disable react-hooks/refs */
  const transport = useMemo(
    () =>
      new AssistantChatTransport({
        api: "/api/assistant",
        body: () => ({ deep: ref.current.deep, pathname: ref.current.context.pathname, location: ref.current.context.location, sessionId }),
      }),
    [sessionId],
  );
  /* eslint-enable react-hooks/refs */
  const runtime = useChatRuntime({
    transport,
    messages: initial,
    adapters: { attachments: assistantAttachmentAdapter },
    onFinish: ({ messages }) => {
      saveConversation(messages);
      saveToHistory(chatId, messages);
    },
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <NewChatBinder onNewChat={onNewChat} onReset={artifact.close} />
      <Thread pathname={context.pathname} hasLocation={Boolean(context.location)} location={context.location} deep={deep} onDeepChange={onDeepChange} />
    </AssistantRuntimeProvider>
  );
}

function NewChatBinder({ onNewChat, onReset }: { onNewChat: (fn: () => void) => void; onReset: () => void }) {
  const aui = useAui();
  useEffect(() => {
    onNewChat(() => {
      aui.thread().reset();
      startNewChat(); // the chat that was on screen stays in History
      onReset();
    });
  }, [aui, onNewChat, onReset]);
  return null;
}

/* ── Offline fallback: no API key → routeQuestion ──────────── */

function OfflineChat() {
  const [draft, setDraft] = useState("");
  const [log, setLog] = useState<{ from: "you" | "bot"; text: string }[]>([]);
  function send(e: FormEvent) {
    e.preventDefault();
    const q = draft.trim();
    if (!q) return;
    setLog((l) => [...l, { from: "you", text: q }, { from: "bot", text: offlineAnswer(q) }]);
    setDraft("");
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="assistant-offline">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5">
        <p role="status" className="glass-tile m-0 px-3.5 py-3 text-sm text-pretty">
          <strong>Assistant not configured.</strong> This deployment has no Anthropic API key, so thought-partner answers and report lookups are off. Ask Sunny and Ask Bubbles still work.
        </p>
        <ol aria-label="Conversation" aria-live="polite" className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
          {log.map((m, i) => (
            <li key={i} className={cx("max-w-[88%] px-3.5 py-2 text-sm", m.from === "you" ? "self-end rounded-2xl rounded-br-md bg-ink text-white" : "glass-tile rounded-bl-md")}>
              {m.text}
            </li>
          ))}
        </ol>
      </div>
      <form onSubmit={send} className="flex gap-2 px-3 pt-2 pb-3 sm:px-4">
        <label htmlFor="assistant-offline-input" className="sr-only">
          Message
        </label>
        <input id="assistant-offline-input" value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" name="message" placeholder="Ask a question…" className={cx(inputClass, "flex-1")} />
        <button type="submit" aria-label="Send message" className={cx("inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-ink text-gold-head", focusRing)}>
          <SendIcon />
        </button>
      </form>
    </div>
  );
}

/* ── Chat history ──────────────────────────────────────────── */

function when(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
}

function HistoryList({ onOpen, onClose }: { onOpen: (id: string) => void; onClose: () => void }) {
  const [chats, setChats] = useState<ChatSummary[]>(() => listHistory());
  const current = currentChatId();
  return (
    <section aria-label="Chat history" data-testid="assistant-history" className="absolute inset-0 z-20 flex flex-col bg-cream/95 backdrop-blur-xl">
      <header className="flex items-center gap-2 border-b border-line/40 px-4 py-2">
        <h3 className="m-0 flex-1 text-sm font-bold">Chat history</h3>
        <a href="/assistant-questions" className={cx("rounded-lg px-2.5 py-1.5 text-sm font-semibold text-bronze-deep hover:bg-white/70", focusRing)}>
          Everyone&apos;s questions
        </a>
        <button type="button" onClick={onClose} className={cx("rounded-lg px-2.5 py-1.5 text-sm font-semibold hover:bg-white/70", focusRing)}>
          Back to chat
        </button>
      </header>
      {chats.length === 0 ? (
        <p className="m-4 text-sm text-muted">No saved chats yet. Each conversation is saved here (in this browser) after the assistant answers.</p>
      ) : (
        <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain p-2">
          {chats.map((c) => (
            <li key={c.id} className="flex items-center gap-1 rounded-xl hover:bg-white/70">
              <button type="button" onClick={() => onOpen(c.id)} className={cx("min-w-0 flex-1 rounded-xl px-3 py-2 text-left", focusRing)}>
                <span className="block truncate text-sm font-semibold">{c.title}</span>
                <span className="block text-xs text-muted">
                  {when(c.updatedAt)} · {c.count} messages{c.id === current ? " · on screen" : ""}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Delete chat: ${c.title}`}
                onClick={() => {
                  deleteFromHistory(c.id);
                  setChats(listHistory());
                }}
                className={cx("mr-1 rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:text-ink", focusRing)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ── Panel shell ───────────────────────────────────────────── */

function useArtifactState() {
  const [doc, setDoc] = useState<ArtifactDoc | null>(null);
  return { doc, open: setDoc, close: () => setDoc(null) };
}

const FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function LeadershipAssistant({ open, onClose, context }: { open: boolean; onClose: () => void; context: AssistantContext }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(readWide);
  const [deep, setDeep] = useState(readDeep);
  const [status, setStatus] = useState<"checking" | "online" | "offline">("checking");
  const artifact = useArtifactState();
  const newChat = useRef<() => void>(() => {});
  const [chatKey, setChatKey] = useState(0);
  const [showHistory, setShowHistory] = useState(false);

  // Is an API key configured? (No secrets cross the wire: just a boolean.)
  useEffect(() => {
    let live = true;
    fetch("/api/assistant", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { configured?: boolean }) => live && setStatus(j.configured ? "online" : "offline"))
      .catch(() => live && setStatus("offline"));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(WIDE_KEY, expanded ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [expanded]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DEEP_KEY, deep ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [deep]);

  // Focus the panel when it opens.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => panelRef.current?.querySelector<HTMLElement>("textarea,input")?.focus(), 30);
    return () => clearTimeout(t);
  }, [open, status]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape" && !e.defaultPrevented) {
      e.stopPropagation();
      if (showHistory) return setShowHistory(false); // Esc leaves History first, then hides the panel
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const items = [...(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  const wide = expanded || Boolean(artifact.doc);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="assistant-title"
      hidden={!open}
      onKeyDown={onKeyDown}
      data-testid="assistant-panel"
      data-wide={wide}
      className={cx(
        "glass fixed z-50 flex flex-col overflow-hidden overscroll-contain bg-linear-to-b from-white/42 to-white/30 backdrop-blur-3xl backdrop-saturate-180 [&[hidden]]:hidden",
        "max-sm:inset-0 max-sm:h-dvh max-sm:w-full max-sm:rounded-none",
        wide
          ? "sm:bottom-5 sm:left-1/2 sm:h-[min(820px,calc(100dvh-2.5rem))] sm:w-[min(960px,calc(100vw-2.5rem))] sm:-translate-x-1/2"
          : "sm:right-(--fab-right) sm:bottom-[calc(var(--assistant-bottom)+var(--assistant-size)+1rem)] sm:h-[min(640px,calc(100dvh-var(--assistant-bottom)-var(--assistant-size)-2.25rem))] sm:w-[420px]",
      )}
    >
      <header className="flex items-center gap-1 border-b border-line/40 py-1.5 pr-1.5 pl-4">
        <span aria-hidden className="mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-ink text-gold-head">
          <SparkleIcon width={16} height={16} />
        </span>
        <h2 id="assistant-title" className="m-0 min-w-0 flex-1 truncate text-[15px] font-bold tracking-tight">
          Leadership Assistant
        </h2>
        {status === "online" && (
          <button type="button" onClick={() => setShowHistory((v) => !v)} aria-label="Chat history" aria-pressed={showHistory} title="Chat history" className={headerButton}>
            <HistoryIcon />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setShowHistory(false);
            newChat.current();
          }}
          aria-label="New chat"
          title="New chat"
          className={headerButton}
        >
          <PlusIcon />
        </button>
        <button
          type="button"
          // An open document also makes the panel wide, so Shrink must close it too or the button would do nothing ("stuck").
          onClick={() => (wide ? (setExpanded(false), artifact.close()) : setExpanded(true))}
          aria-label={wide ? "Shrink panel" : "Expand panel"}
          aria-pressed={wide}
          title={wide ? "Shrink" : "Expand"}
          className={cx(headerButton, "max-sm:hidden")}
        >
          {wide ? <CollapseIcon /> : <ExpandIcon />}
        </button>
        <button type="button" onClick={onClose} aria-label="Close assistant" title="Close" className={headerButton}>
          <CloseIcon />
        </button>
      </header>
      <div className="relative flex min-h-0 flex-1">
        <div className={cx("flex min-h-0 min-w-0 flex-1 flex-col", artifact.doc && "sm:max-w-[54%]")}>
          {status === "checking" ? (
            <p role="status" className="m-4 text-sm text-muted">
              Starting up…
            </p>
          ) : status === "offline" ? (
            <OfflineChat />
          ) : (
            <ArtifactContext.Provider value={{ open: artifact.open }}>
              <OnlineChat
                key={chatKey}
                context={context}
                deep={deep}
                onDeepChange={setDeep}
                artifact={artifact}
                onNewChat={(fn) => {
                  newChat.current = () => {
                    fn();
                    setChatKey((k) => k + 1);
                  };
                }}
              />
            </ArtifactContext.Provider>
          )}
        </div>
        {artifact.doc && <ArtifactPane doc={artifact.doc} onClose={artifact.close} />}
        {showHistory && (
          <HistoryList
            onClose={() => setShowHistory(false)}
            onOpen={(id) => {
              if (openFromHistory(id)) {
                artifact.close();
                setChatKey((k) => k + 1); // remount the chat so it loads the chosen conversation
              }
              setShowHistory(false);
            }}
          />
        )}
      </div>
    </div>
  );
}
