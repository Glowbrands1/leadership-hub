import type { InboundConfig, InboundFamily } from "./config";

/** The sender address from `Name <addr>` or a bare address, lower-cased; null if it is not exactly one address. */
export function extractAddress(from: unknown): string | null {
  if (typeof from !== "string" || from.length > 998) return null;
  const angled = /<([^<>]+)>\s*$/.exec(from.trim());
  const candidate = (angled ? angled[1] : from).trim().toLowerCase();
  return /^[^\s<>@,;]+@[^\s<>@,;]+$/.test(candidate) ? candidate : null;
}

const normalise = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().toLowerCase() : "");

/** Public constants (the same fragments Ask Sunny routes on). Settings can ADD fragments per family (config.extraSubjects), never replace these.
 *  A subject line is somebody else's text: it only selects, never trusts. */
const SUBJECT_FRAGMENTS: Record<InboundFamily, readonly string[]> = {
  comp_report: ["comp report"],
  sales_totals: ["sales totals"],
  spa_engagement: ["spa sessions per unique tanner", "wellness sessions per unique tanner"],
};

export type GateResult =
  | { admitted: true; family: InboundFamily }
  | { admitted: false; reason: "wrong_recipient" | "unknown_sender" | "no_matching_subject" | "family_off" };

/** Recipient (fallback A2), then subject, then exact sender; the first family that passes all of them wins. */
export function admitDelivery(config: InboundConfig, input: { from: unknown; subject: unknown; to: unknown; receivedFor?: unknown }): GateResult {
  if (config.expectedRecipient) {
    const addresses = [input.to, input.receivedFor].flatMap((v) => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []))
      .map((v) => extractAddress(v)).filter((v): v is string => v !== null);
    if (!addresses.includes(config.expectedRecipient)) return { admitted: false, reason: "wrong_recipient" };
  }
  const subject = normalise(input.subject);
  const sender = extractAddress(input.from);
  let matchedSubject = false;
  let sawFamilyOff = false;
  for (const family of Object.keys(SUBJECT_FRAGMENTS) as InboundFamily[]) {
    if (![...SUBJECT_FRAGMENTS[family], ...config.extraSubjects[family]].some((fragment) => subject.includes(fragment))) continue;
    matchedSubject = true;
    if (!config.families.has(family)) { sawFamilyOff = true; continue; }
    if (sender && config.senders[family].has(sender)) return { admitted: true, family };
  }
  if (!matchedSubject) return { admitted: false, reason: "no_matching_subject" };
  return { admitted: false, reason: sawFamilyOff ? "family_off" : "unknown_sender" };
}
