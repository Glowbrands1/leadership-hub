import type { AudioMime } from "./transcribe";

/** Reads the body as a stream and stops as soon as it passes `limit` bytes (Content-Length is not trusted). */
export async function readLimited(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array<ArrayBuffer> | "too_big"> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return "too_big";
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

export const AUDIO_MIME: Record<string, AudioMime> = { "audio/webm": "audio/webm", "audio/mp4": "audio/mp4", "audio/ogg": "audio/ogg", "audio/wav": "audio/wav", "audio/wave": "audio/wav", "audio/x-wav": "audio/wav" };

/** The container the first bytes say this is: WebM (1A 45 DF A3), MP4 ("ftyp" at offset 4), Ogg ("OggS"), WAV ("RIFF"). */
export function sniff(bytes: Uint8Array): AudioMime | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => bytes[i + k] === ch.charCodeAt(0));
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "audio/webm";
  if (at(4, "ftyp")) return "audio/mp4";
  if (at(0, "OggS")) return "audio/ogg";
  if (at(0, "RIFF")) return "audio/wav";
  return null;
}
