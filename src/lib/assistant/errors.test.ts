import { describe, expect, it } from "vitest";
import { BUSY, FILE_IMAGE, FILE_PDF, GENERIC_ERROR, NETWORK, RATE, TIMEOUT, TOO_LONG, describeAssistantError, readableError } from "./errors";

describe("describeAssistantError", () => {
  it("names a file the model couldn't read (the 'Could not process image' failure from testing)", () => {
    expect(describeAssistantError({ name: "AI_APICallError", statusCode: 400, message: "Could not process image" })).toBe(FILE_IMAGE);
    expect(describeAssistantError({ name: "AI_APICallError", statusCode: 400, message: "The PDF specified was not valid." })).toBe(FILE_PDF);
    expect(describeAssistantError({ name: "AI_APICallError", statusCode: 400, message: "prompt is too long: 250000 tokens" })).toBe(TOO_LONG);
  });
  it("separates a busy service, rate limits, timeouts and unknowns", () => {
    expect(describeAssistantError({ name: "AI_APICallError", statusCode: 529, message: "Overloaded" })).toBe(BUSY);
    expect(describeAssistantError({ name: "AI_APICallError", statusCode: 503 })).toBe(BUSY);
    expect(describeAssistantError({ name: "AI_APICallError", statusCode: 429 })).toBe(RATE);
    expect(describeAssistantError({ name: "AbortError" })).toBe(TIMEOUT);
    expect(describeAssistantError(new Error("something odd"))).toBe(GENERIC_ERROR);
    expect(describeAssistantError(undefined)).toBe(GENERIC_ERROR);
  });
});

describe("readableError", () => {
  it("shows the route's own JSON message and our streamed sentences as they are", () => {
    expect(readableError(new Error('{"error":"rate_limited","message":"Too many messages. Try again in 30s."}'))).toBe("Too many messages. Try again in 30s.");
    expect(readableError(new Error(FILE_IMAGE))).toBe(FILE_IMAGE);
  });
  it("never shows raw pages or vague text", () => {
    expect(readableError(new Error("Failed to fetch"))).toBe(NETWORK);
    expect(readableError(new Error("An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT"))).toBe(TIMEOUT);
    expect(readableError(new Error("<!doctype html><html>…</html>"))).toBe(GENERIC_ERROR);
    expect(readableError(new Error("An error occurred."))).toBe(GENERIC_ERROR);
    expect(readableError(undefined)).toBe(GENERIC_ERROR);
  });
});
