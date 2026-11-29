"use client";

import { AuiIf, ComposerPrimitive, ThreadPrimitive, AttachmentPrimitive, useAui, useAuiState } from "@assistant-ui/react";
import { useEffect, useRef, useState } from "react";
import { mentionablePeopleAction } from "@/app/notifications/actions";
import type { Person } from "@/lib/assistant/chat-mentions";
import { ChatPeople, useChatPeople, useMentionPicker } from "./MentionPicker";
import { MAX_FILES_PER_MESSAGE } from "@/lib/assistant/config";
import { suggestionsFor } from "@/lib/assistant/suggestions";
import { cx } from "@/components/ui";
import { PaperclipIcon, CloseIcon, SendIcon, SparkleIcon, StopIcon } from "./icons";
import { AssistantMessage, UserMessage } from "./MessageParts";
import { appendTranscript, useVoiceAvailability, useVoiceInput, VoiceButton, VoiceLivePanel, VoicePanel } from "./VoiceButton";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze";

function Message() {
  const role = useAuiState((s) => s.message.role);
  return role === "user" ? <UserMessage /> : <AssistantMessage />;
}

function EmptyState({ pathname, hasLocation }: { pathname: string; hasLocation: boolean }) {
  const prompts = suggestionsFor(pathname);
  return (
    <div className="flex min-h-full flex-col justify-end gap-4 py-4" data-testid="assistant-empty">
      <div className="flex flex-col gap-2">
        <span aria-hidden className="inline-flex size-11 items-center justify-center rounded-2xl bg-ink text-gold-head">
          <SparkleIcon width={22} height={22} />
        </span>
        <h3 className="m-0 text-xl font-bold tracking-tight text-balance">What are we thinking through?</h3>
        <p className="m-0 max-w-[40ch] text-sm text-pretty text-muted">
          Ask about our reports, or bring a messy problem and think out loud.{hasLocation ? " I can see which salon you're viewing." : ""}
        </p>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Suggested prompts">
        {prompts.map((p) => (
          <li key={p}>
            <ThreadPrimitive.Suggestion
              prompt={p}
              send
              className={cx("glass-tile min-h-11 w-full px-3.5 py-2.5 text-left text-sm font-medium text-pretty hover:bg-white/90", focusRing)}
            >
              {p}
            </ThreadPrimitive.Suggestion>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AttachmentChip() {
  return (
    <AttachmentPrimitive.Root className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full bg-white/70 py-1 pr-1 pl-3 text-xs font-semibold ring-1 ring-white/80" data-testid="attachment-chip">
      <PaperclipIcon width={14} height={14} className="shrink-0 text-bronze-deep" />
      <span className="truncate">
        <AttachmentPrimitive.Name />
      </span>
      <AttachmentPrimitive.Remove aria-label="Remove attachment" className={cx("inline-flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-ink/10", focusRing)}>
        <CloseIcon width={14} height={14} />
      </AttachmentPrimitive.Remove>
    </AttachmentPrimitive.Root>
  );
}

function Composer({ deep, onDeepChange, location }: { deep: boolean; onDeepChange: (v: boolean) => void; location?: string }) {
  const count = useAuiState((s) => s.composer.attachments.length);
  const full = count >= MAX_FILES_PER_MESSAGE;
  // "@" offers the people from the signed-in person's meetings; picking writes "@Full Name".
  const aui = useAui();
  const text = useAuiState((s) => s.composer.text);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mention = useMentionPicker({ people: useChatPeople(), text, setText: (t) => aui.composer().setText(t), inputRef });
  // Voice only fills the box: the person checks the words and presses Send as usual.
  const running = useAuiState((s) => s.thread.isRunning);
  const voice = useVoiceInput({
    availability: useVoiceAvailability(),
    location,
    onText: (t) => {
      aui.composer().setText(appendTranscript(aui.composer().getState().text, t));
      requestAnimationFrame(() => inputRef.current?.focus());
    },
    // Live dictation's ✓ (the owner, 27 Nov 2026: "press check mark and auto send"): what is typed, then the words, sent.
    onSend: (t) => {
      aui.composer().setText(appendTranscript(aui.composer().getState().text, t));
      aui.composer().send();
    },
  });
  return (
    <ComposerPrimitive.AttachmentDropzone className="rounded-2xl data-[dragging=true]:ring-2 data-[dragging=true]:ring-gold">
      <ComposerPrimitive.Root className="glass-tile relative flex flex-col gap-1.5 p-2 focus-within:ring-2 focus-within:ring-bronze">
        <VoiceLivePanel voice={voice} />
        <div className="flex flex-wrap gap-1.5 empty:hidden">
          <ComposerPrimitive.Attachments components={{ Attachment: AttachmentChip }} />
        </div>
        <ComposerPrimitive.Input
          ref={inputRef}
          {...mention.inputProps}
          aria-label="Message the Leadership Assistant"
          name="message"
          autoComplete="off"
          placeholder="Ask anything, @ a teammate, or drop a file…"
          rows={1}
          maxRows={8}
          className="max-h-48 min-h-11 w-full resize-none bg-transparent px-2 py-2.5 text-[15px] outline-none placeholder:text-muted"
        />
        {mention.list}
        <div className="flex items-center justify-between">
          <ComposerPrimitive.AddAttachment
            disabled={full}
            aria-label={full ? `Limit of ${MAX_FILES_PER_MESSAGE} files reached` : "Attach files"}
            className={cx("inline-flex size-11 items-center justify-center rounded-xl text-muted hover:bg-white/70 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40", focusRing)}
          >
            <PaperclipIcon />
          </ComposerPrimitive.AddAttachment>
          <VoiceButton voice={voice} disabled={running} />
          <button
            type="button"
            role="switch"
            aria-checked={deep}
            onClick={() => onDeepChange(!deep)}
            title="Deep think uses the larger model at higher effort: slower and about twice the cost"
            className={cx("mr-auto ml-1 inline-flex min-h-11 items-center gap-2 rounded-xl px-2.5 text-xs font-semibold hover:bg-white/70", focusRing)}
          >
            <span aria-hidden className={cx("relative h-5 w-9 rounded-full transition-colors", deep ? "bg-ink" : "bg-field")}>
              <span className={cx("absolute top-0.5 left-0.5 size-4 rounded-full bg-white transition-transform", deep && "translate-x-4 bg-gold-head")} />
            </span>
            Deep think
          </button>
          <AuiIf condition={(s) => !s.thread.isRunning}>
            <ComposerPrimitive.Send aria-label="Send message" className={cx("inline-flex size-11 items-center justify-center rounded-xl bg-ink text-gold-head hover:bg-nav-active disabled:cursor-not-allowed disabled:opacity-40", focusRing)}>
              <SendIcon />
            </ComposerPrimitive.Send>
          </AuiIf>
          <AuiIf condition={(s) => s.thread.isRunning}>
            <ComposerPrimitive.Cancel aria-label="Stop generating" className={cx("inline-flex size-11 items-center justify-center rounded-xl bg-ink text-gold-head hover:bg-nav-active", focusRing)}>
              <StopIcon />
            </ComposerPrimitive.Cancel>
          </AuiIf>
        </div>
        <VoicePanel voice={voice} />
      </ComposerPrimitive.Root>
    </ComposerPrimitive.AttachmentDropzone>
  );
}

/** Loads the people the chat can @-mention once, when the chat opens. Empty (no picker) if they cannot be read. */
// Loaded once per visit and shared, so reopening the chat (or a new chat) has the list at once.
let peopleOnce: Promise<readonly Person[]> | null = null;
const loadPeople = () =>
  (peopleOnce ??= mentionablePeopleAction()
    .then((p) => (Array.isArray(p) ? p : []))
    .catch(() => {
      peopleOnce = null; // try again next time the chat opens
      return [];
    }));

function useMentionablePeople(): readonly Person[] {
  const [people, setPeople] = useState<readonly Person[]>([]);
  useEffect(() => {
    let live = true;
    loadPeople().then((p) => live && setPeople(p));
    return () => {
      live = false;
    };
  }, []);
  return people;
}

export function Thread({ pathname, hasLocation, location, deep, onDeepChange }: { pathname: string; hasLocation: boolean; location?: string; deep: boolean; onDeepChange: (v: boolean) => void }) {
  const people = useMentionablePeople();
  return (
    <ChatPeople value={people}>
    <ThreadPrimitive.Root className="flex min-h-0 flex-1 flex-col">
      <ThreadPrimitive.Viewport className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 sm:px-5" aria-label="Conversation">
        <ThreadPrimitive.Empty>
          <EmptyState pathname={pathname} hasLocation={hasLocation} />
        </ThreadPrimitive.Empty>
        <div aria-live="polite" aria-relevant="additions">
          <ThreadPrimitive.Messages>{() => <Message />}</ThreadPrimitive.Messages>
        </div>
      </ThreadPrimitive.Viewport>
      <div className="flex flex-col gap-1.5 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-3">
        <Composer deep={deep} onDeepChange={onDeepChange} location={location} />
        <p className="m-0 px-1 text-center text-[11px] text-muted">Can&apos;t change data. Notes it drafts go out only when you press Send. Questions and answers are saved for the team to read. Check important answers.</p>
      </div>
    </ThreadPrimitive.Root>
    </ChatPeople>
  );
}
