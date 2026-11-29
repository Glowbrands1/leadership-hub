"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_SECONDS, MIN_SECONDS } from "@/lib/voice/voice-limits";
import { VOICE_MESSAGES } from "@/lib/voice/messages";

import { SILENT_PEAK, measurePeak, microphoneName, openMicrophone, silentMicrophoneMessage } from "./mic-choice";

/**
 * Records one short clip for the Leadership Assistant's chat box and turns it into text through /api/voice.
 * Tap to start, tap to stop; stops by itself at 60 s. The clip lives in memory only until the answer comes back or the
 * person cancels. No Web Speech API. Nothing here ever changes the chat box except a successful transcript.
 */
export const WARN_AT_SECONDS = 50;
export const PERMISSION_TIMEOUT_MS = 15_000;
export const UPLOAD_TIMEOUT_MS = 50_000;

const FORMATS = ["audio/webm;codecs=opus", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus"];

/** The first format this browser can record, else undefined (the recorder then picks its own). */
export function pickMimeType(): string | undefined {
  const MR = typeof window === "undefined" ? undefined : window.MediaRecorder;
  if (!MR || typeof MR.isTypeSupported !== "function") return undefined;
  return FORMATS.find((f) => {
    try {
      return MR.isTypeSupported(f);
    } catch {
      return false;
    }
  });
}

/** Apps that open links in their own browser often cannot record: Slack, Teams and Gmail. */
export function isInAppBrowser(ua: string): boolean {
  return /\b(Slack|Teams|MSTeams|Gmail)\b/i.test(ua);
}

export function voiceSupported(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  if (typeof window.MediaRecorder === "undefined") return false;
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") return false;
  return !isInAppBrowser(navigator.userAgent ?? "");
}

export type VoicePhase = "idle" | "requesting" | "recording" | "cutoff" | "transcribing";

export interface VoiceRecorderOptions {
  location?: string;
  /** A transcript arrived: put it in the box. */
  onText: (text: string) => void;
  /** The microphone chosen in this browser; the default when none (or when it is not plugged in). */
  deviceId?: string | null;
  /** The microphone opened: the list of microphones can be read again, now with their names. */
  onMicrophoneOpened?: () => void;
}

export interface VoiceRecorder {
  phase: VoicePhase;
  seconds: number;
  error: string | null;
  start: () => void;
  stop: () => void;
  /** After a cut-off: send what was captured. */
  transcribeCut: () => void;
  /** After a cut-off: drop it and record again. */
  retry: () => void;
  /** Drop whatever is held and go back to idle. */
  cancel: () => void;
  clearError: () => void;
}

class TimeoutError extends Error {
  name = "TimeoutError";
}

export function useVoiceRecorder({ location, onText, deviceId = null, onMicrophoneOpened }: VoiceRecorderOptions): VoiceRecorder {
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const clip = useRef<Blob | null>(null);
  const startedAt = useRef(0);
  const duration = useRef(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);
  const upload = useRef<AbortController | null>(null);
  const attempt = useRef(0);
  const endReason = useRef<"stop" | "cut" | "cancel">("stop");
  const stopping = useRef(false);
  const onTextRef = useRef(onText);
  const locationRef = useRef(location);
  const micRef = useRef({ deviceId, onMicrophoneOpened });
  /** The microphone's peak level while recording, and its name, for the "no sound" message. */
  const stopPeak = useRef<(() => number | null) | null>(null);
  const heard = useRef<{ peak: number | null; name: string }>({ peak: null, name: "" });
  useEffect(() => {
    onTextRef.current = onText;
    locationRef.current = location;
    micRef.current = { deviceId, onMicrophoneOpened };
  });

  const releaseMic = useCallback(() => {
    if (tick.current) clearInterval(tick.current);
    tick.current = null;
    if (stopPeak.current) heard.current = { ...heard.current, peak: stopPeak.current() };
    stopPeak.current = null;
    stream.current?.getTracks().forEach((t) => {
      t.onended = null;
      t.onmute = null;
      t.stop();
    });
    stream.current = null;
    wakeLock.current?.release().catch(() => {});
    wakeLock.current = null;
  }, []);

  const dropClip = useCallback(() => {
    clip.current = null;
    chunks.current = [];
  }, []);

  const send = useCallback(async () => {
    const blob = clip.current;
    if (!blob) return;
    setPhase("transcribing");
    setError(null);
    const form = new FormData();
    const type = (blob.type || "audio/webm").split(";")[0];
    form.append("audio", new Blob([blob], { type }), "clip");
    form.append("seconds", Math.min(MAX_SECONDS, duration.current).toFixed(2));
    const loc = locationRef.current;
    if (loc && /^[a-z0-9-]{1,60}$/.test(loc)) form.append("location", loc);
    const controller = new AbortController();
    upload.current = controller;
    const timer = setTimeout(() => controller.abort(new TimeoutError()), UPLOAD_TIMEOUT_MS);
    try {
      const response = await fetch("/api/voice", { method: "POST", body: form, signal: controller.signal, cache: "no-store" });
      let body: { text?: unknown; error?: unknown } = {};
      try {
        body = await response.json();
      } catch {
        body = {};
      }
      if (controller.signal.aborted) return;
      if (response.ok && typeof body.text === "string" && body.text.trim()) {
        onTextRef.current(body.text);
        setPhase("idle");
      } else {
        /*
         * "I did not hear anything" only when the microphone did send sound; when its level stayed at zero the
         * microphone itself is the problem, so it is named (the owner, 27 Nov 2026: "i have usb mic not built in").
         */
        const message = typeof body.error === "string" && body.error.trim() ? body.error : response.ok ? VOICE_MESSAGES.nothingHeard : VOICE_MESSAGES.notAvailable;
        const silent = heard.current.peak !== null && heard.current.peak <= SILENT_PEAK;
        setError(silent && message === VOICE_MESSAGES.nothingHeard ? silentMicrophoneMessage(heard.current.name) : message);
        setPhase("idle");
      }
    } catch (e) {
      if (upload.current !== controller) return; // cancelled
      const timedOut = (e instanceof Error && e.name === "TimeoutError") || controller.signal.reason instanceof TimeoutError;
      setError(timedOut ? VOICE_MESSAGES.timeout : VOICE_MESSAGES.notAvailable);
      setPhase("idle");
    } finally {
      clearTimeout(timer);
      if (upload.current === controller) upload.current = null;
      dropClip(); // the recording is gone once the answer is back
    }
  }, [dropClip]);

  /** The recorder has stopped: decide what to do with what it captured. */
  const finished = useCallback(() => {
    const rec = recorder.current;
    if (!rec) return;
    recorder.current = null;
    releaseMic();
    duration.current = Math.min(MAX_SECONDS, (Date.now() - startedAt.current) / 1000);
    clip.current = new Blob(chunks.current, { type: rec?.mimeType || chunks.current[0]?.type || "" });
    chunks.current = [];
    const reason = endReason.current;
    if (reason === "cancel") {
      dropClip();
      setPhase("idle");
      return;
    }
    if (duration.current <= MIN_SECONDS || clip.current.size === 0) {
      dropClip();
      setError(VOICE_MESSAGES.nothingHeard);
      setPhase("idle");
      return;
    }
    if (reason === "cut") {
      setPhase("cutoff");
      return;
    }
    void send();
  }, [dropClip, releaseMic, send]);

  const end = useCallback(
    (reason: "stop" | "cut" | "cancel") => {
      const rec = recorder.current;
      if (!rec || stopping.current) return;
      stopping.current = true;
      if (tick.current) clearInterval(tick.current);
      tick.current = null;
      endReason.current = reason;
      if (rec.state === "inactive") finished();
      else {
        try {
          rec.stop();
        } catch {
          finished();
        }
      }
    },
    [finished],
  );

  const start = useCallback(async () => {
    if (phase !== "idle" && phase !== "cutoff") return;
    dropClip();
    setError(null);
    setSeconds(0);
    setPhase("requesting");
    const mine = ++attempt.current;
    let media: MediaStream;
    try {
      const asked = openMicrophone(micRef.current.deviceId);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TimeoutError()), PERMISSION_TIMEOUT_MS);
      });
      // A late answer after the wait ran out: release the mic straight away.
      asked.then((s) => attempt.current !== mine && s.getTracks().forEach((t) => t.stop())).catch(() => {});
      try {
        media = await Promise.race([asked, timeout]);
      } finally {
        clearTimeout(timer);
      }
    } catch {
      if (attempt.current === mine) attempt.current++;
      setError(VOICE_MESSAGES.micBlocked);
      setPhase("idle");
      return;
    }
    if (attempt.current !== mine) {
      media.getTracks().forEach((t) => t.stop());
      return;
    }
    stream.current = media;
    heard.current = { peak: null, name: microphoneName(media) };
    stopPeak.current = measurePeak(media);
    micRef.current.onMicrophoneOpened?.();
    let rec: MediaRecorder;
    try {
      const mimeType = pickMimeType();
      rec = mimeType ? new MediaRecorder(media, { mimeType }) : new MediaRecorder(media);
    } catch {
      releaseMic();
      setError(VOICE_MESSAGES.badAudio);
      setPhase("idle");
      return;
    }
    recorder.current = rec;
    chunks.current = [];
    rec.ondataavailable = (e: BlobEvent) => {
      if (e.data && e.data.size > 0) chunks.current.push(e.data);
    };
    rec.onstop = () => finished();
    rec.onerror = () => end("cut");
    for (const track of media.getAudioTracks()) {
      track.onended = () => end("cut");
      track.onmute = () => end("cut");
    }
    endReason.current = "stop";
    stopping.current = false;
    startedAt.current = Date.now();
    try {
      rec.start(1000); // a chunk every second, so a cut-off still has what was said
    } catch {
      recorder.current = null;
      releaseMic();
      setError(VOICE_MESSAGES.badAudio);
      setPhase("idle");
      return;
    }
    setPhase("recording");
    tick.current = setInterval(() => {
      const s = (Date.now() - startedAt.current) / 1000;
      setSeconds(Math.min(MAX_SECONDS, s));
      if (s >= MAX_SECONDS) end("stop");
    }, 250);
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (wl) wakeLock.current = await wl.request("screen");
      if (!recorder.current) {
        wakeLock.current?.release().catch(() => {});
        wakeLock.current = null;
      }
    } catch {
      // No wake lock (older browsers, low battery): recording works without it.
    }
  }, [dropClip, end, finished, phase, releaseMic]);

  const cancel = useCallback(() => {
    attempt.current++;
    if (recorder.current) end("cancel");
    else releaseMic();
    const pending = upload.current;
    upload.current = null;
    pending?.abort();
    dropClip();
    setPhase("idle");
  }, [dropClip, end, releaseMic]);

  // Hidden tab: stop and release the mic; a clip long enough is offered as a cut-off.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") {
        if (recorder.current) end("cut");
        else if (stream.current) releaseMic();
      }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [end, releaseMic]);

  // Leaving (panel closed, page changed): drop everything.
  useEffect(
    () => () => {
      attempt.current++;
      const rec = recorder.current;
      recorder.current = null;
      if (rec) {
        rec.onstop = null;
        try {
          if (rec.state !== "inactive") rec.stop();
        } catch {}
      }
      upload.current?.abort();
      upload.current = null;
      releaseMic();
      clip.current = null;
      chunks.current = [];
    },
    [releaseMic],
  );

  return {
    phase,
    seconds,
    error,
    start: () => void start(),
    stop: () => end("stop"),
    transcribeCut: () => void send(),
    retry: () => void start(),
    cancel,
    clearError: () => setError(null),
  };
}
