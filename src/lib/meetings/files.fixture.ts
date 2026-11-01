/**
 * A FAKE in-memory file store for fixture mode (MEETINGS_DATA_SOURCE=fixture, never on production). Nothing here is
 * company data: it exists so the Shared files block can be tried and tested without a Storage bucket.
 */
export interface FixtureObject {
  bytes: Uint8Array;
  mime: string;
}
type Files = Map<string, FixtureObject>;
const g = globalThis as unknown as { __meetingsFixtureFiles?: Files };

export function fixtureFiles(): Files {
  if (!g.__meetingsFixtureFiles) g.__meetingsFixtureFiles = new Map();
  return g.__meetingsFixtureFiles;
}
