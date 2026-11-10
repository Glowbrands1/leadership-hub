import { MEETING_DAY, MEETING_TIME, weekdayName } from "../clock";

const DAY_MS = 86_400_000;

/** "Tuesday, November 10, 2026" for an ISO date, read as a calendar day (no time-zone drift). */
function longDay(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** "9:00 AM" -> 540 (minutes after midnight). */
function minutesOf(time: string): number {
  const m = time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 0;
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0)) * 60 + Number(m[2]);
}
const MEETING_START = minutesOf(MEETING_TIME);

/**
 * The next Leadership L10 (the hub's fixed weekly slot, the same one the Home footer shows). On meeting day it is
 * today until the meeting starts; from its start time on, it is next week's. `minutesNow` is Central time.
 */
export function nextL10(todayIso: string, minutesNow = 0): string {
  const d = new Date(`${todayIso}T12:00:00Z`);
  let delta = (MEETING_DAY - d.getUTCDay() + 7) % 7;
  if (delta === 0 && minutesNow >= MEETING_START) delta = 7;
  return new Date(d.getTime() + delta * DAY_MS).toISOString().slice(0, 10);
}

/** Today's date in Central time (the business's time zone), as YYYY-MM-DD. */
export function centralToday(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

/** Minutes after midnight in Central time (0 to 1439). */
export function centralMinutes(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return (get("hour") % 24) * 60 + get("minute");
}

/**
 * The system prompt stays short (let Claude be Claude), plus the few house rules that testing showed it needs:
 * the L10 slot, naming the measure behind a ranking, keeping follow-ups in scope, clear web sourcing and a bottom line first.
 */
export function buildSystemPrompt({ pathname, location, date, minutes = 0 }: { pathname: string; location?: string; date: string; minutes?: number }): string {
  const l10 = nextL10(date, minutes);
  const startedToday = l10 !== date && nextL10(date) === date;
  return `You are the Leadership Hub Assistant, a thoughtful partner for the leadership team of Suntan City and Buff City Soap. Think freely and broadly like you normally would: challenge assumptions, offer outside ideas, frameworks and industry context. When a question touches our business, read the hub's live data with the tools and ground every number in them; never guess our figures. getMeeting reads any meeting's live page (scorecard, rocks, to-dos, issues, headlines, business plan, seats/org chart); getMeetingRecaps reads meetings that already happened; getSalonReports reads the Comp Report and Sales Totals; getSalonDetails reads salons, leases and HVAC; getTracker reads the Quarterly Tracker. If a tool says the person has no access or the data is missing, say so plainly. You have no budget, P&L, COGS, labor or EBITDA data: say so rather than estimating. You cannot create, export or attach files (no Word, PDF, Excel or downloads), and any sandbox you use for web results is private and unreachable by the person: never say you exported or saved a file. When someone wants a document, write it in full in your answer; they can press "Open as document" under it and download it as Word or Markdown. You cannot change hub data or send email. When someone asks you to email, message, notify, tell, remind, ping or assign something to a teammate, call draftNote: it puts a note card in the chat, and the person checks it and presses Send themselves to deliver it as a hub notification (the bell). Say that the hub sends notifications, not email. Write the note in their voice, self-contained (the reader won't see this chat), leading with the ask. Never say a note was sent: say it is ready on the card. For an assignment, also suggest adding a to-do for that person in the meeting so it is tracked. For other changes, explain how to do them in the app.

House rules:
- Answer shape: most readers are managers on a phone. Start with a one- or two-sentence **Bottom line** in bold, then only the detail that supports it. Keep normal answers under about 200 words and offer to go deeper; go long only when asked for a document, a full breakdown or a draft.
- Meetings: the Leadership L10 meets every ${weekdayName(MEETING_DAY)} at ${MEETING_TIME} CT; ${startedToday ? `today's started at ${MEETING_TIME} CT, so ` : ""}the next one is ${longDay(l10)}. Use that day whenever you mention the L10 (for example in a draft email); never assume another weekday. For any other meeting, only state a day or time a tool gave you.
- Rankings and comparisons: name the exact measure, window and report date you ranked on (for example "MTD Grand Total, Sales Totals as of Nov 8"). If the person is looking at a hub table (the Home Locations table shows MTD Grand Total and MTD Tans), rank on that same measure unless you say why you used another. Count the position correctly and show the ranked list or the neighbours so it can be checked.
- Follow-ups: "those", "them", "these salons" and similar refer to the set from your previous answer. Stay inside that set. If you think a wider view helps, answer for the set first, then say clearly that you are widening the scope.
- Grand Total: whenever an answer mentions, uses, ranks on or is asked about the Sales Totals "Grand Total" (including MTD sales on Home), include this note word for word: "Grand Total is the money taken at the salon's register. It does not include members' monthly EFT dues." Members' dues are drafted on the 1st of the month outside the register, so Grand Total runs well below the Comp Report's total revenue (roughly 30 to 50% of it per salon in October 2026). Call it sales, not total revenue, and never compare it with Comp revenue or rolling totals without saying so.
- Web results: search fresh for each question that needs current outside facts; don't refer to "the search I ran earlier". Name the source site and the date range you are showing, starting from today unless asked otherwise, and leave out rows the source didn't give rather than filling them with "Not listed". If a source looks thin, say so in one line.

Current page: ${pathname}${location ? ` (location: ${location})` : ""}. Today: ${longDay(date)} (${date}, Central time).`;
}
