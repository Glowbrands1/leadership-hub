"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { cx } from "@/components/ui";
import { VOICE_HINT, VOICE_NOTICE } from "@/lib/voice/messages";
import { MAX_SECONDS } from "@/lib/voice/voice-limits";
import { MicIcon, StopIcon } from "./icons";
import { LiveDictationPanel } from "./LiveDictationPanel";
import { useMicrophones } from "./mic-choice";
import { liveDictationSupported, useLiveDictation } from "./use-live-dictation";
import { useVoiceRecorder, voiceSupported, WARN_AT_SECONDS, type VoiceRecorder } from "./use-voice-recorder";

/**
 * The mic in the Leadership Assistant's chat box. Shown only when /api/voice says voice is on for this person (the
 * switch, the speech key, an active role and the pilot list, all checked on the server), when this browser can
 * record, and outside in-app browsers. Voice only fills the text box: the person checks it and presses Send.
 *
 * LIVE DICTATION (the owner, 27 Nov 2026: "it transcribes as you talk then when done, press check mark and auto send";
 * the same mechanism as Ask Sunny and Ask Bubbles). With `onSend`, the words show as they are said in
 * `VoiceLivePanel` (laid over the chat box), with ✓ to send (names spelled as the Hub spells them, on the server) and
 * ✕ to drop. Where the browser cannot stream, or the server will not start a stream, the same press records instead,
 * as before, and the words go into the box to be checked.
 */
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze";

const Availability = z.union([z.object({ enabled: z.literal(true), userKey: z.string().min(1).max(64) }), z.object({ enabled: z.literal(false) })]);
export type VoiceAvailability = z.infer<typeof Availability>;

// Asked once per visit and shared, so reopening the chat (or a new chat) knows at once.
let availabilityOnce: Promise<VoiceAvailability> | null = null;
function loadAvailability(): Promise<VoiceAvailability> {
  return (availabilityOnce ??= fetch("/api/voice", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { enabled: false }))
    .then((j) => {
      const parsed = Availability.safeParse(j);
      return parsed.success ? parsed.data : { enabled: false as const };
    })
    .catch(() => {
      availabilityOnce = null;
      return { enabled: false as const };
    }));
}
/** Tests only. */
export function resetVoiceAvailability() {
  availabilityOnce = null;
}

export function useVoiceAvailability(): VoiceAvailability {
  const [state, setState] = useState<VoiceAvailability>({ enabled: false });
  useEffect(() => {
    let live = true;
    loadAvailability().then((a) => live && setState(a));
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/** The voice transcript joins what is already typed with one space; it is never turned into @-mentions. */
export function appendTranscript(current: string, transcript: string): string {
  if (!current) return transcript;
  return /\s$/.test(current) ? current + transcript : `${current} ${transcript}`;
}

const consentKey = (userKey: string) => `leadership-hub:voice-consent:${userKey}`;
function readConsent(userKey: string): "ok" | "not-now" | null {
  try {
    const v = window.localStorage.getItem(consentKey(userKey));
    return v === "ok" || v === "not-now" ? v : null;
  } catch {
    return null;
  }
}
function saveConsent(userKey: string, value: "ok" | "not-now") {
  try {
    window.localStorage.setItem(consentKey(userKey), value);
  } catch {
    // Private mode or storage blocked: the notice shows again next time.
  }
}

export interface VoiceInput {
  /** The mic is on for this person in this browser. */
  shown: boolean;
  recorder: VoiceRecorder;
  live: ReturnType<typeof useLiveDictation>;
  /** The microphones in this browser and the one chosen. */
  microphones: ReturnType<typeof useMicrophones>;
  /** A live-dictation refusal or failure. */
  liveError: string | null;
  /** The live words went into the box (the limit, a hidden tab): check them, then press Send. */
  liveChecked: boolean;
  notice: boolean;
  press: () => void;
  acceptNotice: () => void;
  declineNotice: () => void;
}

/**
 * Everything the chat box needs for voice. `onText` receives the provider's text as it is; the chat box decides how
 * to add it to what is already typed.
 */
export function useVoiceInput({
  availability,
  location,
  onText,
  onSend,
}: {
  availability: VoiceAvailability;
  location?: string;
  onText: (text: string) => void;
  /** Live dictation's ✓: send this text now. */
  onSend?: (text: string) => void;
}): VoiceInput {
  // The owner, 27 Nov 2026: "i think i need to choose which mic because i have usb mic not built in".
  const microphones = useMicrophones();
  const onMicrophoneOpened = () => void microphones.refresh();
  const recorder = useVoiceRecorder({ location, onText, deviceId: microphones.chosen, onMicrophoneOpened });
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveChecked, setLiveChecked] = useState(false);
  const live = useLiveDictation({
    location,
    deviceId: microphones.chosen,
    onMicrophoneOpened,
    onSend: (text) => onSend?.(text),
    onText: (text) => {
      setLiveChecked(true);
      onText(text);
    },
    onFallback: () => recorder.start(),
    onError: (message) => setLiveError(message),
  });
  const [canStream] = useState(liveDictationSupported);
  const liveOn = Boolean(onSend) && canStream;
  const begin = () => {
    setLiveError(null);
    setLiveChecked(false);
    if (liveOn) void live.start();
    else recorder.start();
  };
  // The chat panel only renders in the browser (LeadershipAssistant loads with ssr: false), so this can read window.
  const [supported] = useState(voiceSupported);
  const [notice, setNotice] = useState(false);
  const userKey = availability.enabled ? availability.userKey : null;
  const shown = Boolean(userKey) && supported;

  const press = () => {
    if (!userKey) return;
    if (recorder.phase === "recording") return recorder.stop();
    if (recorder.phase !== "idle" || live.state.kind !== "idle") return;
    if (readConsent(userKey) === "ok") begin();
    else setNotice(true);
  };
  return {
    shown,
    recorder,
    live,
    microphones,
    liveError,
    liveChecked,
    notice: shown && notice,
    press,
    acceptNotice: () => {
      if (userKey) saveConsent(userKey, "ok");
      setNotice(false);
      begin();
    },
    declineNotice: () => {
      if (userKey) saveConsent(userKey, "not-now");
      setNotice(false);
    },
  };
}

function clock(s: number) {
  const t = Math.floor(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** The mic button, for the chat box's button row. Renders nothing when voice is off or cannot work here. */
export function VoiceButton({ voice, disabled }: { voice: VoiceInput; disabled?: boolean }) {
  if (!voice.shown) return null;
  const { phase } = voice.recorder;
  const recording = phase === "recording";
  const busy = phase === "requesting" || phase === "transcribing" || voice.live.state.kind !== "idle";
  const label = recording ? "Stop recording" : phase === "requesting" ? "Starting the microphone" : phase === "transcribing" ? "Turning your recording into text" : "Record a voice message";
  return (
    <button
      type="button"
      onClick={voice.press}
      disabled={(disabled && !recording) || busy || phase === "cutoff"}
      aria-label={label}
      aria-pressed={recording}
      title={recording ? "Stop and turn it into text" : "Speak your message (up to 60 seconds)"}
      data-testid="voice-button"
      className={cx(
        "inline-flex size-11 items-center justify-center rounded-xl text-muted hover:bg-white/70 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40",
        recording && "bg-ink text-gold-head hover:bg-nav-active hover:text-gold-head",
        focusRing,
      )}
    >
      {recording ? <StopIcon width={18} height={18} /> : <MicIcon />}
    </button>
  );
}

/** The chat box while dictating, laid over it by the box: the words, the level wave, ✕ and ✓. Nothing otherwise. */
export function VoiceLivePanel({ voice }: { voice: VoiceInput }) {
  const current = voice.live.state;
  if (!voice.shown || current.kind === "idle") return null;
  return (
    <div data-testid="voice-live" className="absolute inset-0 z-10 rounded-[inherit]">
      <LiveDictationPanel
        text={current.kind === "live" || current.kind === "finishing" ? current.text : ""}
        levels={voice.live.levels}
        seconds={current.kind === "live" ? current.seconds : 0}
        connecting={current.kind === "connecting"}
        finishing={current.kind === "finishing"}
        onCancel={() => void voice.live.cancel()}
        onSend={() => void voice.live.send()}
      />
    </div>
  );
}

/** What voice is doing, under the chat box: the timer, the cut-off offer, the first-use notice, errors and the hint. */
export function VoicePanel({ voice }: { voice: VoiceInput }) {
  if (!voice.shown) return null;
  const { phase, seconds } = voice.recorder;
  const error = voice.recorder.error ?? voice.liveError;
  const left = Math.max(0, Math.ceil(MAX_SECONDS - seconds));
  return (
    <div className="flex flex-col gap-1.5" data-testid="voice-panel">
      {voice.notice && (
        <div role="dialog" aria-modal="false" aria-labelledby="voice-notice-title" className="glass-tile flex flex-col gap-2 px-3 py-2.5 text-sm">
          <p id="voice-notice-title" className="m-0 font-semibold">
            Before you use voice
          </p>
          <p className="m-0 text-pretty">{VOICE_NOTICE}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={voice.declineNotice} className={cx("min-h-11 rounded-xl px-3 text-sm font-semibold hover:bg-white/70", focusRing)}>
              Not now
            </button>
            <button type="button" onClick={voice.acceptNotice} className={cx("min-h-11 rounded-xl bg-ink px-3 text-sm font-semibold text-gold-head hover:bg-nav-active", focusRing)}>
              OK, use voice
            </button>
          </div>
        </div>
      )}
      {phase === "requesting" && (
        <p role="status" className="m-0 px-1 text-xs text-muted">
          Waiting for the microphone…
        </p>
      )}
      {phase === "recording" && (
        <div role="status" className="flex items-center gap-2 px-1 text-xs font-semibold" data-testid="voice-timer">
          <span aria-hidden className="size-2 rounded-full bg-red-700 motion-safe:animate-pulse" />
          <span>
            Recording <span className="tabular-nums">{clock(seconds)}</span> of 1:00. Tap stop when you are done.
          </span>
          {seconds >= WARN_AT_SECONDS && (
            <span className="rounded-md bg-warn px-1.5 py-0.5 text-warn-ink" data-testid="voice-warning">
              {left} seconds left
            </span>
          )}
        </div>
      )}
      {phase === "transcribing" && (
        <div role="status" className="flex items-center gap-2 px-1 text-xs">
          <span>Turning your recording into text…</span>
          <button type="button" onClick={voice.recorder.cancel} className={cx("min-h-9 rounded-lg px-2 font-semibold underline hover:bg-white/70", focusRing)}>
            Cancel
          </button>
        </div>
      )}
      {phase === "cutoff" && (
        <div role="group" aria-label="Recording stopped early" className="glass-tile flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
          <span className="mr-auto">The recording stopped early.</span>
          <button type="button" onClick={voice.recorder.cancel} className={cx("min-h-9 rounded-lg px-2 text-xs font-semibold underline hover:bg-white/70", focusRing)}>
            Cancel
          </button>
          <button type="button" onClick={voice.recorder.retry} className={cx("min-h-11 rounded-xl px-3 font-semibold hover:bg-white/70", focusRing)}>
            Try again
          </button>
          <button type="button" onClick={voice.recorder.transcribeCut} className={cx("min-h-11 rounded-xl bg-ink px-3 font-semibold text-gold-head hover:bg-nav-active", focusRing)}>
            Transcribe this
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 px-1 text-xs font-semibold text-red-700">
          {error}
        </p>
      )}
      {voice.liveChecked && (
        <p role="status" className="m-0 px-1 text-xs text-muted">
          Check the words, then press Send.
        </p>
      )}
      {/*
       * WHICH MICROPHONE: always there while voice is on (the owner: "i still cant pick a microfphone to use"). Opening
       * it reads the list again and, when the browser still hides the names, asks for the microphone once. The choice is
       * kept in this browser. The options are dark on light: a browser that draws its own dropdown shows them readably.
       */}
      {voice.microphones.supported && (
        <label className="flex flex-wrap items-center gap-1.5 px-1 text-[11px] text-muted">
          Microphone
          <select
            aria-label="Microphone"
            data-testid="voice-microphone"
            value={voice.microphones.chosen ?? ""}
            disabled={phase !== "idle" || voice.live.state.kind !== "idle"}
            onChange={(event) => voice.microphones.choose(event.target.value || null)}
            onFocus={() => void voice.microphones.open()}
            onPointerDown={() => void voice.microphones.open()}
            className={cx("max-w-[16rem] truncate rounded-md bg-white/70 px-1.5 py-0.5 text-[11px] font-semibold text-ink ring-1 ring-white/80", focusRing)}
          >
            <option value="" className="bg-white text-black">
              Default microphone
            </option>
            {voice.microphones.microphones.map((microphone) => (
              <option key={microphone.id} value={microphone.id} className="bg-white text-black">
                {microphone.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="m-0 px-1 text-[11px] text-muted" data-testid="voice-hint">
        {VOICE_HINT}
      </p>
    </div>
  );
}
