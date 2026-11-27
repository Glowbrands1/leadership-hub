import { describe, expect, it } from "vitest";

import { voiceInputEnabledFor } from "./voice-config";

/* The owner, 27 Nov 2026: "can you roll out the mic to all pls, all users + all apps". Invented addresses only. */
const ON = { VOICE_INPUT_ENABLED: "true", ASSEMBLYAI_API_KEY: "test-key" };

describe("voiceInputEnabledFor", () => {
  it("a listed email only, by default", () => {
    const env = { ...ON, VOICE_INPUT_USERS: "ada@example.test" };
    expect(voiceInputEnabledFor({ email: "ada@example.test", hasActiveRole: true }, env)).toBe(true);
    expect(voiceInputEnabledFor({ email: "bea@example.test", hasActiveRole: true }, env)).toBe(false);
    expect(voiceInputEnabledFor({ email: "ada@example.test", hasActiveRole: true }, { ...ON, VOICE_INPUT_USERS: "" })).toBe(false);
  });

  it('"*": everyone with an active role, still only with the switch, the key and an email', () => {
    const env = { ...ON, VOICE_INPUT_USERS: " * " };
    expect(voiceInputEnabledFor({ email: "anyone@example.test", hasActiveRole: true }, env)).toBe(true);
    expect(voiceInputEnabledFor({ email: "anyone@example.test", hasActiveRole: false }, env)).toBe(false);
    expect(voiceInputEnabledFor({ email: "", hasActiveRole: true }, env)).toBe(false);
    expect(voiceInputEnabledFor({ email: "anyone@example.test", hasActiveRole: true }, { ...env, VOICE_INPUT_ENABLED: "" })).toBe(false);
    expect(voiceInputEnabledFor({ email: "anyone@example.test", hasActiveRole: true }, { ...env, ASSEMBLYAI_API_KEY: "" })).toBe(false);
  });
});
