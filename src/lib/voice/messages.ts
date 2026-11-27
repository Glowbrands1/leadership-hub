/**
 * Every sentence the person can see from voice input, in one place (the route and the mic button both use them).
 * Never a blank message.
 */
export const VOICE_MESSAGES = {
  micBlocked: "Your microphone is blocked. Allow it in your browser or phone settings, or type your message.",
  nothingHeard: "I did not hear anything. Check your microphone and try again.",
  tooLong: "That recording was too long. Keep it under 60 seconds.",
  badAudio: "I could not use that recording. Try again, or type your message.",
  personDay: "You have used today's voice limit. Type your message instead.",
  companyDay: "Voice is paused for today. Type your message instead.",
  busy: "Voice is busy. Try again in a few seconds, or type your message.",
  timeout: "Voice took too long. Your recording was not saved. Try again, or type your message.",
  notAvailable: "Voice is not available right now. Please type your message.",
} as const;

export const perMinuteMessage = (seconds: number) => `Try again in ${Math.max(1, Math.ceil(seconds))} seconds.`;

export const VOICE_NOTICE =
  "Voice turns your speech into text using AssemblyAI, a speech service. Your recording is sent to them, including any names you say, and the names of people in your meetings, and of the salons and stores in Salon Details, may be sent as spelling hints. We do not keep the recording. After you press Send, your question is saved in the team's question log like a typed one, and everyone with Hub access can read it. Check the words before you send.";

export const VOICE_HINT = "Voice sends your recording to AssemblyAI to make text.";

export type VoiceErrorCode =
  | "cross_site"
  | "not_signed_in"
  | "not_available"
  | "bad_request"
  | "too_long"
  | "bad_audio"
  | "no_speech"
  | "rate_minute"
  | "rate_day"
  | "rate_company"
  | "busy"
  | "timeout";
