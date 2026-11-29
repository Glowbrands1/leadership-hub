import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VOICE_MESSAGES } from "@/lib/voice/messages";
import { MIC_STORAGE_KEY } from "./mic-choice";
import { appendTranscript, resetVoiceAvailability, useVoiceAvailability, useVoiceInput, VoiceButton, VoicePanel } from "./VoiceButton";

/*
 * Which microphone (ported from Ask Sunny). The owner, 27 Nov 2026, on live voice: recording said "I did not hear
 * anything. Check your microphone and try again.", and "i think i need to choose which mic because i have usb mic not
 * built in". A fake microphone, MediaRecorder, audio level and voice route; device names are invented.
 */
const USER_KEY = "00000000-0000-4000-8000-0000000000c1";
const BUILT_IN = { deviceId: "built-in-1", kind: "audioinput", label: "Built-in Microphone", groupId: "g1" };
const USB = { deviceId: "usb-1", kind: "audioinput", label: "USB Microphone", groupId: "g2" };

class FakeRecorder {
  static isTypeSupported = () => true;
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    if (this.state === "inactive") return;
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array(4096)], { type: this.mimeType }) });
    setTimeout(() => this.onstop?.(), 0);
  }
}

class FakeAudioContext {
  createMediaStreamSource() {
    return { connect: vi.fn() };
  }
  createAnalyser() {
    return { fftSize: 1024, connect: vi.fn(), disconnect: vi.fn(), getFloatTimeDomainData: (a: Float32Array) => a.fill(level) };
  }
  close = vi.fn(async () => undefined);
}

let getUserMedia: ReturnType<typeof vi.fn>;
let devices: (typeof BUILT_IN)[];
let deviceListeners: (() => void)[];
let level: number;
let postAnswer: () => Response;

function Harness() {
  const [text, setText] = useState("");
  const voice = useVoiceInput({ availability: useVoiceAvailability(), location: "omaha-west", onText: (t) => setText((cur) => appendTranscript(cur, t)) });
  return (
    <div>
      <textarea aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} />
      <VoiceButton voice={voice} />
      <VoicePanel voice={voice} />
    </div>
  );
}

const flush = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const picker = () => screen.queryByRole("combobox", { name: "Microphone" }) as HTMLSelectElement | null;

async function recordOnce() {
  fireEvent.click(screen.getByRole("button", { name: "Record a voice message" }));
  await flush();
  await flush(2_100);
  fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
  await flush();
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  resetVoiceAvailability();
  devices = [BUILT_IN, USB];
  deviceListeners = [];
  level = 0.004;
  const track = { stop: vi.fn(), onended: null, onmute: null, label: "USB Microphone" };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  getUserMedia = vi.fn(async () => stream);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia,
      enumerateDevices: vi.fn(async () => devices),
      addEventListener: (_type: string, listener: () => void) => deviceListeners.push(listener),
      removeEventListener: vi.fn(),
    },
  });
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/604.1" });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  postAnswer = () => Response.json({ text: "what is on the agenda" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => (init?.method === "POST" ? postAnswer() : Response.json({ enabled: true, userKey: USER_KEY }))),
  );
  window.localStorage.setItem(`leadership-hub:voice-consent:${USER_KEY}`, "ok");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('"i think i need to choose which mic because i have usb mic not built in"', () => {
  it("a Microphone choice lists this browser's microphones, and the one chosen is the one recorded from", async () => {
    render(<Harness />);
    await flush();
    const choice = picker()!;
    expect([...choice.options].map((o) => o.textContent)).toEqual(["Default microphone", "Built-in Microphone", "USB Microphone"]);
    fireEvent.change(choice, { target: { value: "usb-1" } });
    expect(window.localStorage.getItem(MIC_STORAGE_KEY)).toBe("usb-1");
    await recordOnce();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: "usb-1" } } });
  });

  it("the choice is remembered in this browser", async () => {
    window.localStorage.setItem(MIC_STORAGE_KEY, "usb-1");
    render(<Harness />);
    await flush();
    expect(picker()!.value).toBe("usb-1");
  });

  // CHANGED ON PURPOSE (the owner, 27 Nov 2026: "i still cant pick a microfphone to use"): the choice used to hide
  // with one microphone listed, which is also what a browser shows before it has been allowed one. It always shows now.
  it("one microphone: the choice still shows, with it in the list", async () => {
    devices = [USB];
    render(<Harness />);
    await flush();
    expect([...picker()!.options].map((o) => o.textContent)).toEqual(["Default microphone", "USB Microphone"]);
  });

  it("the saved microphone is unplugged: the default is used, never forced", async () => {
    window.localStorage.setItem(MIC_STORAGE_KEY, "usb-1");
    devices = [BUILT_IN, { ...BUILT_IN, deviceId: "headset-1", label: "Headset" }];
    render(<Harness />);
    await flush();
    expect(picker()!.value).toBe("");
    await recordOnce();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
  });

  it("the saved microphone cannot be opened (gone since the list was read): the default is opened instead", async () => {
    window.localStorage.setItem(MIC_STORAGE_KEY, "usb-1");
    getUserMedia.mockImplementationOnce(async () => {
      throw new DOMException("gone", "OverconstrainedError");
    });
    render(<Harness />);
    await flush();
    await recordOnce();
    expect(getUserMedia).toHaveBeenNthCalledWith(1, { audio: { deviceId: { exact: "usb-1" } } });
    expect(getUserMedia).toHaveBeenNthCalledWith(2, { audio: true });
  });

  it("a microphone plugged in later appears in the choice", async () => {
    devices = [BUILT_IN];
    render(<Harness />);
    await flush();
    expect([...picker()!.options].map((o) => o.textContent)).not.toContain("USB Microphone");
    devices = [BUILT_IN, USB];
    await act(async () => {
      for (const listener of deviceListeners) listener();
    });
    await flush();
    expect([...picker()!.options].map((o) => o.textContent)).toContain("USB Microphone");
  });
});

describe('"I did not hear anything. Check your microphone and try again." only when nothing was heard', () => {
  it("a quiet USB microphone is not 'no sound': the provider's own answer is said", async () => {
    level = 0.004;
    postAnswer = () => Response.json({ error: VOICE_MESSAGES.nothingHeard }, { status: 422 });
    render(<Harness />);
    await flush();
    await recordOnce();
    expect(screen.getByRole("alert").textContent).toBe(VOICE_MESSAGES.nothingHeard);
  });

  it("the microphone sent no sound at all: it is named, and another can be picked", async () => {
    level = 0;
    postAnswer = () => Response.json({ error: VOICE_MESSAGES.nothingHeard }, { status: 422 });
    render(<Harness />);
    await flush();
    await recordOnce();
    expect(screen.getByRole("alert").textContent).toBe("No sound came from your microphone (USB Microphone). Choose another microphone and try again.");
    expect(picker()).not.toBeNull();
  });
});

describe('"i still cant pick a microfphone to use" (the owner, 27 Nov 2026)', () => {
  const HIDDEN = { deviceId: "", kind: "audioinput", label: "", groupId: "" };

  it("before the browser has been allowed a microphone: the choice shows; opening it asks once, then lists them by name", async () => {
    devices = [HIDDEN];
    render(<Harness />);
    await flush();
    const choice = picker()!;
    expect([...choice.options].map((o) => o.textContent)).toEqual(["Default microphone"]);
    const track = { stop: vi.fn(), label: "USB Microphone" };
    getUserMedia.mockImplementationOnce(async () => {
      devices = [BUILT_IN, USB];
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    });
    fireEvent.focus(choice);
    await flush();
    await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(track.stop).toHaveBeenCalled();
    expect([...picker()!.options].map((o) => o.textContent)).toEqual(["Default microphone", "Built-in Microphone", "USB Microphone"]);
    fireEvent.focus(picker()!);
    await flush();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it("the names already show: opening it reads the list again and never asks for the microphone", async () => {
    devices = [BUILT_IN];
    render(<Harness />);
    await flush();
    devices = [BUILT_IN, USB];
    fireEvent.pointerDown(picker()!);
    await flush();
    expect([...picker()!.options].map((o) => o.textContent)).toContain("USB Microphone");
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("the options are dark on light, readable in a browser that draws its own dropdown", async () => {
    render(<Harness />);
    await flush();
    for (const option of picker()!.options) expect(option.className).toMatch(/bg-white/);
    for (const option of picker()!.options) expect(option.className).toMatch(/text-black/);
  });
});
