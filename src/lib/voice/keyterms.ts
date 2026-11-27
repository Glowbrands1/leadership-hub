import "server-only";

import { LOCATIONS } from "@/lib/data/locations";
import { listMyMeetings, listPeopleInMyMeetings } from "@/lib/meetings/data.server";
import { spokenVocabulary, type SpokenPerson, type SpokenVocabulary } from "./spoken-names";

/**
 * Spelling hints for the speech provider, built on the server from the database as the signed-in person. Nothing here
 * comes from the browser except the page's location id, which only selects a salon name from LOCATIONS (the same list
 * the assistant route accepts). Names only: never emails or ids. The list is never logged.
 *
 * The owner, 27 Nov 2026: "i said Curt, it spelled it as Kurt"; "make sure sunny bubble and leadership hub know the
 * spelling of all employee"; "also salon names too and store". The people are everyone in this person's own meetings
 * (the database answers as them), and the salons and stores are Salon Details' own names, read through the same
 * password check and database role as that page, so only when it is open to this person. The same names are the
 * `vocabulary` the voice route corrects the transcript's spelling against (`spoken-names.ts`); it stays on the server.
 */
export const MAX_KEYTERMS = 100;
export const MAX_KEYTERM_CHARS = 8000;
const MAX_WORDS = 6;

/** One short fixed description of the speech. */
export const VOICE_PROMPT = "A manager is asking an assistant a question about their team's leadership meetings and salons.";

export interface KeytermSources {
  people: () => Promise<readonly { name: string }[]>;
  meetings: () => Promise<readonly { name: string }[]>;
  /** Salon Details' salons and stores, by name; nothing when that page is not open to this person. */
  places?: () => Promise<readonly { name: string }[]>;
}

export const defaultKeytermSources: KeytermSources = {
  people: () => listPeopleInMyMeetings(),
  meetings: async () => {
    const mine = await listMyMeetings();
    return mine.ok ? mine.meetings : [];
  },
  places: async () => {
    // The same password check and database role as the Salon Details page (and the assistant's loadSalons).
    const { appLoaders } = await import("@/lib/assistant/app-loaders.server");
    const salons = await appLoaders.loadSalons();
    return salons.ok ? Object.values(salons.data.SALONS ?? {}).map((salon) => ({ name: salon.name })) : [];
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

export interface VoiceHints {
  readonly keyterms: string[];
  /** The people and salons the transcript's spelling is checked against. Server only: never sent or logged. */
  readonly vocabulary: SpokenVocabulary;
}

/** A full name as the hint vocabulary reads it: "Robin Example" → first "Robin", last "Example". */
function personOf(name: string): SpokenPerson {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  return { firstName: first, lastName: rest.join(" ") };
}

/**
 * Never throws: a source that cannot be read adds nothing. Order: the people, the meetings, the page's salon, the
 * Salon Details salons and stores, then the people's first names alone.
 */
export async function buildVoiceHints(location: string | null, sources: KeytermSources = defaultKeytermSources): Promise<VoiceHints> {
  const safe = async (load: (() => Promise<readonly { name: string }[]>) | undefined) => {
    if (!load) return [];
    try {
      const rows = await load();
      return Array.isArray(rows) ? rows.map((r) => r?.name).filter((n): n is string => typeof n === "string") : [];
    } catch {
      return [];
    }
  };
  const [people, meetings, places] = await Promise.all([safe(sources.people), safe(sources.meetings), safe(sources.places)]);
  const salon = locationName(location);
  const persons = people.map(personOf);
  const firstNames = persons.map((person) => person.firstName).filter(Boolean);
  return {
    keyterms: assembleKeyterms([people, meetings, salon ? [salon] : [], places, firstNames]),
    vocabulary: spokenVocabulary(persons, [...places, ...(salon ? [salon] : [])].map((name, index) => ({ id: `place-${index}`, names: [name] }))),
  };
}

/** The hint list alone. */
export async function buildKeyterms(location: string | null, sources: KeytermSources = defaultKeytermSources): Promise<string[]> {
  return (await buildVoiceHints(location, sources)).keyterms;
}
