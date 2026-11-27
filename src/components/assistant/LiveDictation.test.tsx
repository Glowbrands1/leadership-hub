import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joinTurns, toPcm16 } from "./use-live-dictation";
import { appendTranscript, resetVoiceAvailability, useVoiceAvailability, useVoiceInput, VoiceButton, VoiceLivePanel, VoicePanel } from "./VoiceButton";

/*
 * Live dictation in the Leadership Assistant's chat box. The owner, 27 Nov 2026: "it transcribes as you talk then when
 * done, press check mark and auto send", and "i said Curt, it spelled it as Kurt" (here invented: "Cade Holloway",
 * heard as "Kade"). The socket, the audio graph and /api/voice/stream are fakes.
 */
const USER_KEY = "00000000-0000-4000-8000-0000000000c1";

class FakeSocket {
  static last: FakeSocket | null = null;
  static readonly OPEN = 1;
  readyState = 0;
  binaryType = "blob";
  sent: unknown[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.last = this;
  }
  send(data: unknown) {
    this.sent.push(data);
    if (typeof data === "string" && JSON.parse(data).type === "Terminate") queueMicrotask(() => this.say({ type: "Termination", session_duration_seconds: 4.5 }));
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.say({ type: "Begin", id: "s1" });
  }
  say(message: Record<string, unknown>) {
    act(() => this.onmessage?.({ data: JSON.stringify(message) } as MessageEvent));
  }
}
class FakeAudioContext {
  audioWorklet = { addModule: vi.fn(async () => undefined) };
  createMediaStreamSource() {
    return { connect: vi.fn() };
  }
  createAnalyser() {
    return { fftSize: 512, connect: vi.fn(), disconnect: vi.fn(), getFloatTimeDomainData: (a: Float32Array) => a.fill(0.004) };
  }
  close = vi.fn(async () => undefined);
}
class FakeWorkletNode {
  port = { onmessage: null as unknown, close: vi.fn() };
  disconnect = vi.fn();
}

let routeCalls: Record<string, unknown>[];
let startAnswer: () => Response;

function Harness({ onSend }: { onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  const voice = useVoiceInput({ availability: useVoiceAvailability(), onText: (t) => setText((cur) => appendTranscript(cur, t)), onSend });
  return (
    <div style={{ position: "relative" }}>
      <VoiceLivePanel voice={voice} />
      <textarea aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} />
      <VoiceButton voice={voice} />
      <VoicePanel voice={voice} />
    </div>
  );
}

beforeEach(() => {
  resetVoiceAvailability();
  window.localStorage.setItem(`leadership-hub:voice-consent:${USER_KEY}`, "ok");
  const track = { stop: vi.fn() };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [track], getAudioTracks: () => [track] })) } });
  vi.stubGlobal("MediaRecorder", class {
    static isTypeSupported = () => true;
    state = "inactive";
    start() {
      this.state = "recording";
    }
    stop() {}
  });
  routeCalls = [];
  startAnswer = () => Response.json({ socketUrl: "wss://streaming.assemblyai.com/v3/ws?token=t", session: "usage-1.sig", maxSeconds: 60 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/voice/stream") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        routeCalls.push(body);
        if (body.action === "start") return startAnswer();
        return Response.json(body.outcome === "send" ? { text: String(body.text).replace("Kade", "Cade"), traceId: "usage-1" } : { ok: true });
      }
      return Response.json({ enabled: true, userKey: USER_KEY });
    }),
  );
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.stubGlobal("AudioWorkletNode", FakeWorkletNode);
  // A few animation frames run, so the level (a quiet voice) is measured; then they stop.
  let frames = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames += 1;
    if (frames <= 4) setTimeout(() => callback(frames * 100), 0);
    return frames;
  });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  FakeSocket.last = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function startDictating() {
  const mic = await screen.findByRole("button", { name: "Record a voice message" });
  fireEvent.click(mic);
  await waitFor(() => expect(FakeSocket.last).not.toBeNull());
  FakeSocket.last!.open();
}

describe('"it transcribes as you talk then when done, press check mark and auto send"', () => {
  it("the words show as they are said; ✓ sends them with the Hub's spelling (i said Cade, it heard Kade)", async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await startDictating();
    FakeSocket.last!.say({ type: "Turn", turn_order: 0, transcript: "Add a to-do for Kade Holloway", end_of_turn: true });
    expect(screen.getByTestId("live-dictation-text").textContent).toBe("Add a to-do for Kade Holloway");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith("Add a to-do for Cade Holloway"));
    expect(routeCalls.at(-1)).toMatchObject({ action: "finish", outcome: "send", seconds: 4.5 });
  });

  it("✕ drops it: nothing is sent", async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await startDictating();
    fireEvent.click(screen.getByRole("button", { name: "Cancel dictation" }));
    await waitFor(() => expect(routeCalls.at(-1)).toMatchObject({ action: "finish", outcome: "discard" }));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByTestId("live-dictation")).toBeNull();
  });

  it("the server will not start a stream: the same press records instead", async () => {
    startAnswer = () => Response.json({ code: "stream_unavailable", error: "x" }, { status: 503 });
    render(<Harness onSend={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Record a voice message" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Stop recording|Starting the microphone/ })).toBeTruthy());
    expect(screen.queryByTestId("live-dictation")).toBeNull();
  });

  it("turns are joined in order, and the audio is 16-bit PCM", () => {
    expect(joinTurns(new Map([[1, "b"], [0, "a"]]))).toBe("a b");
    expect(new DataView(toPcm16(new Float32Array([1]))).getInt16(0, true)).toBe(32767);
  });
});
