import "server-only";

import { LOCATIONS } from "@/lib/data/locations";
import { listMyMeetings, listPeopleInMyMeetings } from "@/lib/meetings/data.server";

/**
 * Spelling hints for the speech provider, built on the server from the database as the signed-in person. Nothing here
 * comes from the browser except the page's location id, which only selects a salon name from LOCATIONS (the same list
 * the assistant route accepts). Names only: never emails or ids. The list is never logged.
 */
export const MAX_KEYTERMS = 100;
export const MAX_KEYTERM_CHARS = 8000;
const MAX_WORDS = 6;

/** One short fixed description of the speech. */
export const VOICE_PROMPT = "A manager is asking an assistant a question about their team's leadership meetings and salons.";

export interface KeytermSources {
  people: () => Promise<readonly { name: string }[]>;
  meetings: () => Promise<readonly { name: string }[]>;
}

export const defaultKeytermSources: KeytermSources = {
  people: () => listPeopleInMyMeetings(),
  meetings: async () => {
    const mine = await listMyMeetings();
    return mine.ok ? mine.meetings : [];
  },
};

/** The salon name for a location id, only when it is one of the known LOCATIONS. */
export function locationName(location: unknown): string | null {
  return typeof location === "string" ? (LOCATIONS.find((l) => l.id === location)?.name ?? null) : null;
}

/** Order kept: people, then meetings, then the salon. Duplicates (any letter case) and terms over 6 words are dropped. */
export function assembleKeyterms(groups: readonly (readonly string[])[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let chars = 0;
  for (const group of groups) {
    for (const raw of group) {
      if (typeof raw !== "string") continue;
      const term = raw.replace(/\s+/g, " ").trim();
      if (!term || term.split(" ").length > MAX_WORDS || term.includes("@")) continue;
      const key = term.toLowerCase();
      if (seen.has(key)) continue;
      if (out.length >= MAX_KEYTERMS || chars + term.length > MAX_KEYTERM_CHARS) return out;
      seen.add(key);
      out.push(term);
      chars += term.length;
    }
  }
  return out;
}

/** Never throws: a source that cannot be read adds nothing. */
export async function buildKeyterms(location: string | null, sources: KeytermSources = defaultKeytermSources): Promise<string[]> {
  const safe = async (load: () => Promise<readonly { name: string }[]>) => {
    try {
      const rows = await load();
      return Array.isArray(rows) ? rows.map((r) => r?.name).filter((n): n is string => typeof n === "string") : [];
    } catch {
      return [];
    }
  };
  const [people, meetings] = await Promise.all([safe(sources.people), safe(sources.meetings)]);
  const salon = locationName(location);
  return assembleKeyterms([people, meetings, salon ? [salon] : []]);
}
