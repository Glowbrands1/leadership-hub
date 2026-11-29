"use client";

import { ActionBarPrimitive, AuiIf, ComposerPrimitive, MessagePrimitive, groupPartByType, useAuiState } from "@assistant-ui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { artifactTitle, collectCitations, formatDuration, isArtifactWorthy, toolLabel } from "@/lib/assistant/citations";
import { readableError } from "@/lib/assistant/errors";
import { isNoteDraft } from "@/lib/assistant/notes";
import { cx } from "@/components/ui";
import { useArtifacts } from "./artifact-context";
import { BrainIcon, CheckIcon, ChevronIcon, CopyIcon, DocumentIcon, GlobeIcon, PaperclipIcon, PencilIcon, RefreshIcon, ReportIcon } from "./icons";
import { MarkdownText } from "./Markdown";
import { NoteCard } from "./NoteCard";
import { ReminderCard } from "./ReminderCard";
import { isReminderDraft } from "@/lib/calendar/reminders";
import { ChatMentionText, useChatPeople } from "./MentionPicker";
import { SourceViewer } from "./SourceViewer";

const chipBase = "inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold";
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze";

/* ── Thinking ─────────────────────────────────────────────── */

/** Wall-clock thinking time. The runtime may supply timing; when it doesn't we measure it here. */
function useThinkingClock(running: boolean) {
  const clock = useRef<{ start?: number; end?: number }>({});
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!running) return;
    clock.current = { start: Date.now() };
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => {
      clearInterval(id);
      clock.current.end = Date.now();
      setNow(Date.now()); // re-render once so the final duration shows
    };
  }, [running]);
  return { clock, now };
}

interface GroupPartLike {
  status: { type: string };
  timing?: { startedAt: number; completedAt?: number };
}

/** Collapsible "Thinking…" block: open while streaming, collapses once the answer starts, shows duration. */
function ThinkingBlock({ part, children }: { part: GroupPartLike; children: ReactNode }) {
  const running = part.status.type === "running";
  // Normal mode often thinks only briefly or not at all; an empty block would just say "Thought for less than a second".
  const hasReasoning = useAuiState((s) => s.message.parts.some((p) => p.type === "reasoning" && p.text.trim() !== ""));
  const [override, setOverride] = useState<boolean | null>(null);
  const open = override ?? running;
  const { clock, now } = useThinkingClock(running);
  const { start, end } = clock.current;
  const seconds = part.timing
    ? ((part.timing.completedAt ?? now) - part.timing.startedAt) / 1000
    : start
      ? ((end ?? now ?? start) - start) / 1000
      : undefined;
  if (!running && !hasReasoning) return null;
  // Only a real duration is shown. Under 1 s the summary simply arrived in one piece, so no time is claimed.
  const label = running ? "Thinking…" : seconds !== undefined && seconds >= 1 ? `Thought for ${formatDuration(seconds)}` : "Show reasoning";
  return (
    <div className="my-1 rounded-2xl bg-white/35 ring-1 ring-white/60" data-testid="thinking-block" data-open={open}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOverride(!open)}
        className={cx("flex min-h-11 w-full items-center gap-2 rounded-2xl px-3 text-left text-sm font-semibold text-muted", focusRing)}
      >
        <BrainIcon width={16} height={16} />
        <span>{label}</span>
        <ChevronIcon width={16} height={16} className={cx("ml-auto transition-transform", open && "rotate-90")} />
      </button>
      {open && <div className="px-3 pb-3 text-[13px] leading-relaxed whitespace-pre-wrap text-muted">{children}</div>}
    </div>
  );
}

/* ── Tool status chips ────────────────────────────────────── */

interface ToolPartLike {
  toolName: string;
  args?: unknown;
  status: { type: string };
  result?: unknown;
  isError?: boolean;
}

function ToolChip({ part }: { part: ToolPartLike }) {
  const running = part.status.type === "running";
  const failed = part.isError || part.status.type === "incomplete";
  const isWeb = part.toolName.startsWith("web_");
  const label = failed ? `Couldn't finish: ${toolLabel(part.toolName, part.args, true).toLowerCase()}` : toolLabel(part.toolName, part.args, !running);
  return (
    <div
      role="status"
      data-testid="tool-chip"
      className={cx(chipBase, "my-1 mr-1.5 bg-white/55 text-ink ring-1 ring-white/70", failed && "text-warn-ink ring-warn")}
    >
      {running ? (
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-gold motion-safe:animate-pulse" />
      ) : failed ? null : (
        <CheckIcon width={14} height={14} className="shrink-0 text-bronze-deep" />
      )}
      {isWeb && <GlobeIcon width={14} height={14} className="shrink-0" />}
      <span className="truncate">{label}</span>
    </div>
  );
}

/* ── Citations ────────────────────────────────────────────── */

function Favicon({ domain }: { domain: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <GlobeIcon width={14} height={14} className="shrink-0" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny third-party favicon, not worth next/image
    <img src={`https://${domain}/favicon.ico`} alt="" width={14} height={14} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="size-3.5 shrink-0 rounded-sm" />
  );
}

function Citations() {
  const parts = useAuiState((s) => s.message.parts);
  const [openSource, setOpenSource] = useState<string | null>(null);
  const { reports, web } = collectCitations(parts as never);
  if (!reports.length && !web.length) return null;
  const opened = reports.find((r) => r.source === openSource);
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-1.5" aria-label="Sources" role="group" data-testid="citations">
        {reports.map((r) => {
          const isOpen = r.source === openSource;
          return (
            <button
              key={r.source}
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenSource(isOpen ? null : r.source)}
              title="Show what the assistant read"
              className={cx(chipBase, "bg-sunny text-ink ring-1 ring-gold/60 hover:bg-gold-head/40", isOpen && "bg-gold-head/60", focusRing)}
            >
              <ReportIcon width={14} height={14} className="shrink-0 text-bronze-deep" />
              <span className="truncate">{r.source}</span>
              {r.sample ? <span className="shrink-0 font-normal text-muted">· sample</span> : null}
            </button>
          );
        })}
        {web.map((w) => (
          <a key={w.url} href={w.url} target="_blank" rel="noopener noreferrer" title={w.title} className={cx(chipBase, "bg-white/65 text-ink ring-1 ring-white/80 hover:bg-white/90", focusRing)}>
            <Favicon domain={w.domain} />
            <span className="truncate">{w.domain}</span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ))}
      </div>
      {opened ? <SourceViewer citation={opened} onClose={() => setOpenSource(null)} /> : null}
    </div>
  );
}

/* ── Artifacts-lite ───────────────────────────────────────── */

function OpenDocumentButton({ text }: { text: string }) {
  const { open } = useArtifacts();
  return (
    <button
      type="button"
      onClick={() => open({ title: artifactTitle(text), markdown: text })}
      className={cx("mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-3.5 text-sm font-semibold text-gold-head hover:bg-nav-active", focusRing)}
    >
      <DocumentIcon width={16} height={16} />
      Open as document
    </button>
  );
}

function AnswerText({ text, running }: { text: string; running: boolean }) {
  return (
    <>
      <MarkdownText />
      {!running && isArtifactWorthy(text) && <OpenDocumentButton text={text} />}
    </>
  );
}

/* ── Errors ───────────────────────────────────────────────── */

/** Says what went wrong (a file the model couldn't read, a timeout, a busy service…) instead of a generic "try again". */
function ErrorNotice() {
  const error = useAuiState((s) => (s.message.status?.type === "incomplete" && s.message.status.reason === "error" ? s.message.status.error : undefined));
  return (
    <p role="alert" data-testid="assistant-error" className="my-2 rounded-xl bg-warn/70 px-3 py-2 text-sm font-medium text-warn-ink">
      {readableError(error)}
    </p>
  );
}

/* ── Messages ─────────────────────────────────────────────── */

const groupBy = groupPartByType({ reasoning: ["group-thinking"] });

const iconButton =
  "inline-flex size-11 items-center justify-center rounded-xl text-muted hover:bg-white/70 hover:text-ink " + focusRing;

export function AssistantMessage() {
  return (
    <MessagePrimitive.Root className="group/msg flex flex-col items-start gap-1 py-2" data-testid="assistant-message">
      <div className="w-full max-w-full min-w-0">
        <MessagePrimitive.GroupedParts groupBy={groupBy}>
          {({ part, children }) => {
            switch (part.type) {
              case "group-thinking":
                return <ThinkingBlock part={part}>{children}</ThinkingBlock>;
              case "reasoning":
                return <>{part.text}</>;
              case "text":
                return <AnswerText text={part.text} running={part.status.type === "running"} />;
              case "tool-call":
                // A drafted note is a card the person sends themselves; anything else is a status chip.
                if (part.toolName === "draftReminder" && isReminderDraft(part.result)) return <ReminderCard part={part} />;
                return part.toolName === "draftNote" && isNoteDraft(part.result) ? <NoteCard part={part} /> : <ToolChip part={part as never} />;
              case "indicator":
                return (
                  <span role="status" aria-label="Assistant is working" className="my-2 inline-flex gap-1">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="size-1.5 rounded-full bg-bronze motion-safe:animate-pulse" style={{ animationDelay: `${i * 150}ms` }} />
                    ))}
                  </span>
                );
              default:
                return null;
            }
          }}
        </MessagePrimitive.GroupedParts>
        <MessagePrimitive.Error>
          <ErrorNotice />
        </MessagePrimitive.Error>
      </div>
      <Citations />
      <ActionBarPrimitive.Root hideWhenRunning autohide="not-last" className="-ml-2.5 flex gap-0.5">
        <ActionBarPrimitive.Copy className={iconButton} aria-label="Copy answer">
          <AuiIf condition={(s) => s.message.isCopied}>
            <CheckIcon width={16} height={16} />
          </AuiIf>
          <AuiIf condition={(s) => !s.message.isCopied}>
            <CopyIcon width={16} height={16} />
          </AuiIf>
        </ActionBarPrimitive.Copy>
        <ActionBarPrimitive.Reload className={iconButton} aria-label="Regenerate answer">
          <RefreshIcon width={16} height={16} />
        </ActionBarPrimitive.Reload>
      </ActionBarPrimitive.Root>
    </MessagePrimitive.Root>
  );
}

function AttachmentList() {
  return (
    <MessagePrimitive.Attachments>
      {({ attachment }) => (
        // Shown above the dark bubble, on the light panel: dark chip with light text so it is always readable.
        <span data-testid="sent-attachment" className={cx(chipBase, "bg-ink text-white ring-1 ring-ink/20")}>
          <PaperclipIcon width={14} height={14} className="shrink-0 text-gold-head" />
          <span className="truncate">{attachment.name}</span>
        </span>
      )}
    </MessagePrimitive.Attachments>
  );
}

/** The person's own text, with teammates they picked with "@" as name chips. */
function UserText({ text }: { text: string }) {
  return <>{ChatMentionText({ text, people: useChatPeople() })}</>;
}

export function UserMessage() {
  // Only the most recent user message can be edited and resent.
  const canEdit = useAuiState((s) => {
    const msgs = s.thread.messages;
    for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === "user") return msgs[i].id === s.message.id;
    return false;
  });
  return (
    <MessagePrimitive.Root className="group/msg flex flex-col items-end gap-1 py-2" data-testid="user-message">
      <AuiIf condition={(s) => !s.message.composer.isEditing}>
        <div className="flex max-w-[88%] flex-col items-end gap-1.5">
          <div className="flex flex-wrap justify-end gap-1.5 empty:hidden">
            <AttachmentList />
          </div>
          {/* A message that is only a file has no text: no empty black bubble. */}
          <AuiIf condition={(s) => s.message.parts.some((p) => p.type === "text" && p.text.trim() !== "")}>
            <div className="rounded-2xl rounded-br-md bg-ink px-3.5 py-2.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap text-white">
              <MessagePrimitive.Parts components={{ Text: UserText }} />
            </div>
          </AuiIf>
        </div>
        {canEdit && (
          <ActionBarPrimitive.Root hideWhenRunning className="flex">
            <ActionBarPrimitive.Edit className={iconButton} aria-label="Edit and resend">
              <PencilIcon width={16} height={16} />
            </ActionBarPrimitive.Edit>
          </ActionBarPrimitive.Root>
        )}
      </AuiIf>
      <AuiIf condition={(s) => s.message.composer.isEditing}>
        <EditComposer />
      </AuiIf>
    </MessagePrimitive.Root>
  );
}


function EditComposer() {
  return (
    <ComposerPrimitive.Root className="w-full rounded-2xl bg-white/80 p-2 ring-1 ring-white focus-within:ring-2 focus-within:ring-bronze">
      <ComposerPrimitive.Input name="edit-message" autoComplete="off" aria-label="Edit your message" className="max-h-40 min-h-16 w-full resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none" />
      <div className="flex justify-end gap-2 pt-1">
        <ComposerPrimitive.Cancel className={cx("min-h-11 rounded-xl px-3.5 text-sm font-semibold hover:bg-white/70", focusRing)}>Cancel</ComposerPrimitive.Cancel>
        <ComposerPrimitive.Send className={cx("min-h-11 rounded-xl bg-ink px-3.5 text-sm font-semibold text-gold-head", focusRing)}>Resend</ComposerPrimitive.Send>
      </div>
    </ComposerPrimitive.Root>
  );
}
