import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VOICE_HINT, VOICE_MESSAGES, VOICE_NOTICE } from "@/lib/voice/messages";
import { appendTranscript, resetVoiceAvailability, useVoiceAvailability, useVoiceInput, VoiceButton, VoicePanel } from "./VoiceButton";

/* The chat box's mic, with a fake MediaRecorder, a fake microphone and fake timers. Invented text only. */
const USER_KEY = "00000000-0000-4000-8000-0000000000c1";

class FakeTrack {
  stop = vi.fn();
  onended: (() => void) | null = null;
  onmute: (() => void) | null = null;
}
let track: FakeTrack;
const recorders: FakeRecorder[] = [];
class FakeRecorder {
  static isTypeSupported = vi.fn((t: string) => t === "audio/webm;codecs=opus");
  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(_stream: unknown, opts?: { mimeType?: string }) {
    this.mimeType = opts?.mimeType ?? "audio/webm";
    recorders.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    if (this.state === "inactive") return;
    this.state = "inactive";
    const bytes = new Uint8Array(4096);
    bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
    this.ondataavailable?.({ data: new Blob([bytes], { type: this.mimeType }) });
    setTimeout(() => this.onstop?.(), 0);
  }
}

let getUserMedia: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;
let postAnswer: () => Response | Promise<Response>;
let available: unknown;

function Harness({ disabled = false, initial = "" }: { disabled?: boolean; initial?: string }) {
  const [text, setText] = useState(initial);
  const voice = useVoiceInput({ availability: useVoiceAvailability(), location: "omaha-west", onText: (t) => setText((cur) => appendTranscript(cur, t)) });
  return (
    <div>
      <textarea aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button">Attach images or PDFs</button>
      <VoiceButton voice={voice} disabled={disabled} />
      <VoicePanel voice={voice} />
    </div>
  );
}

const flush = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const mic = () => screen.queryByRole("button", { name: /Record a voice message|Stop recording|Starting the microphone|Turning your recording/ });
const box = () => screen.getByLabelText("Message") as HTMLTextAreaElement;

async function renderHarness(props: { disabled?: boolean; initial?: string } = {}) {
  render(<Harness {...props} />);
  await flush();
}
async function startRecording() {
  fireEvent.click(mic()!);
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2026-11-26T03:00:00Z"));
  resetVoiceAvailability();
  recorders.length = 0;
  track = new FakeTrack();
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  getUserMedia = vi.fn(async () => stream);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1" });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  available = { enabled: true, userKey: USER_KEY };
  postAnswer = () => Response.json({ text: "what is on the agenda" });
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === "POST" ? postAnswer() : Response.json(available)));
  vi.stubGlobal("fetch", fetchMock);
  window.localStorage.setItem(`leadership-hub:voice-consent:${USER_KEY}`, "ok");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "POST");

describe("VoiceButton: when the mic shows", () => {
  it("hidden when the server says voice is off (switch off, or an email not on the pilot list)", async () => {
    available = { enabled: false };
    await renderHarness();
    expect(mic()).toBeNull();
    expect(screen.queryByText(VOICE_HINT)).toBeNull();
    expect(screen.getByRole("button", { name: "Attach images or PDFs" })).toBeInTheDocument();
  });

  it("hidden when the browser has no MediaRecorder", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    await renderHarness();
    expect(mic()).toBeNull();
  });

  it.each(["Slack/4.41", "Teams/1.7 MSTeams", "Gmail/6.0"])("hidden in an in-app browser (%s)", async (app) => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: `Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 ${app}` });
    await renderHarness();
    expect(mic()).toBeNull();
  });

  it("shown with an accessible name, the hint line, after the paperclip", async () => {
    await renderHarness();
    const button = screen.getByRole("button", { name: "Record a voice message" });
    expect(button).toHaveClass("size-11");
    expect(screen.getByText(VOICE_HINT)).toBeInTheDocument();
    const buttons = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(buttons.indexOf("Record a voice message")).toBe(buttons.indexOf("Attach images or PDFs") + 1);
  });

  it("disabled while the assistant is answering", async () => {
    await renderHarness({ disabled: true });
    expect(screen.getByRole("button", { name: "Record a voice message" })).toBeDisabled();
  });
});

describe("VoiceButton: recording", () => {
  it("tap to start, a visible timer, tap to stop: the text is added to what was typed", async () => {
    await renderHarness({ initial: "Quick question:" });
    await startRecording();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(recorders[0].mimeType).toBe("audio/webm;codecs=opus");
    await flush(3000);
    expect(screen.getByTestId("voice-timer")).toHaveTextContent("Recording 0:03 of 1:00");
    fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
    await flush(10);
    expect(track.stop).toHaveBeenCalled();
    const [url, init] = posts()[0] as [string, RequestInit];
    expect(url).toBe("/api/voice");
    const form = init.body as FormData;
    expect((form.get("audio") as Blob).type).toBe("audio/webm");
    expect(form.get("seconds")).toBe("3.00");
    expect(form.get("location")).toBe("omaha-west");
    expect([...form.keys()].sort()).toEqual(["audio", "location", "seconds"]);
    expect(box().value).toBe("Quick question: what is on the agenda");
    expect(mic()).toHaveAccessibleName("Record a voice message");
  });

  it("a warning at 50 s and an automatic stop at 60 s", async () => {
    await renderHarness();
    await startRecording();
    await flush(49_000);
    expect(screen.queryByTestId("voice-warning")).toBeNull();
    await flush(1_500);
    expect(screen.getByTestId("voice-warning")).toHaveTextContent("10 seconds left");
    await flush(10_000);
    expect(recorders[0].state).toBe("inactive");
    await flush(10);
    expect(Number((posts()[0][1] as RequestInit & { body: FormData }).body.get("seconds"))).toBe(60);
    expect(box().value).toBe("what is on the agenda");
  });

  it("mic denied: the blocked sentence in an alert", async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    await renderHarness({ initial: "typed" });
    await startRecording();
    expect(screen.getByRole("alert")).toHaveTextContent(VOICE_MESSAGES.micBlocked);
    expect(box().value).toBe("typed");
  });

  it("no answer to the permission prompt within 15 s: the blocked sentence", async () => {
    getUserMedia.mockReturnValueOnce(new Promise(() => {}));
    await renderHarness();
    await startRecording();
    expect(screen.queryByRole("alert")).toBeNull();
    await flush(15_000);
    expect(screen.getByRole("alert")).toHaveTextContent(VOICE_MESSAGES.micBlocked);
    expect(mic()).toHaveAccessibleName("Record a voice message");
  });

  it("cut off (the mic track ended) after more than 0.5 s: offers 'Transcribe this' or 'Try again'", async () => {
    await renderHarness({ initial: "typed" });
    await startRecording();
    await flush(4000);
    act(() => track.onended?.());
    await flush(10);
    const offer = screen.getByRole("group", { name: "Recording stopped early" });
    expect(offer).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Transcribe this" }));
    await flush(10);
    expect(posts()).toHaveLength(1);
    expect(box().value).toBe("typed what is on the agenda");
  });

  it("cut off and 'Try again' records afresh without sending", async () => {
    await renderHarness();
    await startRecording();
    await flush(2000);
    act(() => track.onmute?.());
    await flush(10);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await flush(10);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Stop recording" })).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it("cut off and 'Cancel' drops the clip without sending and without asking for the mic again", async () => {
    await renderHarness({ initial: "typed" });
    await startRecording();
    await flush(3000);
    act(() => track.onended?.());
    await flush(10);
    const offer = screen.getByRole("group", { name: "Recording stopped early" });
    fireEvent.click(within(offer).getByRole("button", { name: "Cancel" }));
    await flush(10);
    expect(screen.queryByRole("group", { name: "Recording stopped early" })).toBeNull();
    expect(posts()).toHaveLength(0);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Record a voice message" })).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box().value).toBe("typed");
  });

  it("a hidden tab stops and releases the mic", async () => {
    await renderHarness();
    await startRecording();
    await flush(2000);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await flush(10);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    expect(track.stop).toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Recording stopped early" })).toBeInTheDocument();
  });

  it("under half a second: 'I did not hear anything', nothing sent", async () => {
    await renderHarness();
    await startRecording();
    await flush(300);
    fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
    await flush(10);
    expect(posts()).toHaveLength(0);
    expect(screen.getByRole("alert")).toHaveTextContent(VOICE_MESSAGES.nothingHeard);
  });

  it.each([
    [503, VOICE_MESSAGES.busy],
    [429, VOICE_MESSAGES.personDay],
    [413, VOICE_MESSAGES.tooLong],
  ])("a failure (%i) keeps the typed text and shows the sentence", async (status, message) => {
    postAnswer = () => Response.json({ error: message, code: "x" }, { status });
    await renderHarness({ initial: "keep this" });
    await startRecording();
    await flush(2000);
    fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
    await flush(10);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(box().value).toBe("keep this");
  });

  it("a blank error answer still shows a sentence", async () => {
    postAnswer = () => new Response("", { status: 500 });
    await renderHarness({ initial: "keep this" });
    await startRecording();
    await flush(2000);
    fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
    await flush(10);
    expect(screen.getByRole("alert")).toHaveTextContent(VOICE_MESSAGES.notAvailable);
    expect(box().value).toBe("keep this");
  });

  it("no answer within 50 s: the timeout sentence", async () => {
    postAnswer = () => new Promise<Response>(() => {});
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return Response.json(available);
      return new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    });
    await renderHarness({ initial: "keep this" });
    await startRecording();
    await flush(2000);
    fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
    await flush(10);
    expect(screen.getByRole("status")).toHaveTextContent("Turning your recording into text");
    await flush(50_000);
    expect(screen.getByRole("alert")).toHaveTextContent(VOICE_MESSAGES.timeout);
    expect(box().value).toBe("keep this");
  });
});

describe("VoiceButton: first use", () => {
  it("shows the notice; 'Not now' saves the choice and does not open the mic", async () => {
    window.localStorage.clear();
    await renderHarness();
    fireEvent.click(mic()!);
    await flush();
    expect(screen.getByRole("dialog")).toHaveTextContent(VOICE_NOTICE);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await flush();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(`leadership-hub:voice-consent:${USER_KEY}`)).toBe("not-now");
  });

  it("'OK, use voice' saves the choice under the userKey and starts recording; next time no notice", async () => {
    window.localStorage.clear();
    await renderHarness();
    fireEvent.click(mic()!);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "OK, use voice" }));
    await flush();
    expect(window.localStorage.getItem(`leadership-hub:voice-consent:${USER_KEY}`)).toBe("ok");
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Stop recording" })).toBeInTheDocument();
  });
});

describe("appendTranscript", () => {
  it("adds one space only when text is already there", () => {
    expect(appendTranscript("", "hello")).toBe("hello");
    expect(appendTranscript("Hi", "there")).toBe("Hi there");
    expect(appendTranscript("Hi ", "there")).toBe("Hi there");
    expect(appendTranscript("Ask @Robin", "about it")).toBe("Ask @Robin about it");
  });
});
