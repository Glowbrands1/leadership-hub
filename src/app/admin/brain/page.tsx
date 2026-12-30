import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { brainConfig, listBrainKeys, getBrainDepartments } from "@/lib/brain/client.server";
import { loadBrainPeople, viewerBrainAccess } from "@/lib/brain/data.server";
import { assignStores } from "@/lib/brain/stores.server";
import { isListed, toBrainPerson } from "@/lib/brain/people";
import { BrainLinks } from "./BrainLinks";
import { BrainTabs } from "./BrainTabs";

export const metadata: Metadata = { title: "Company Brain" };

export default function BrainPage() {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading…</p>}>
      <BrainContent />
    </Suspense>
  );
}

/** The proxy already answers 404 to everyone else (src/lib/hub-auth.ts); this is the second check, before anything is read. */
async function BrainContent() {
  const access = await viewerBrainAccess();
  if (!access.manage) notFound();
  const connected = !!brainConfig();
  const [found, brain, catalog] = await Promise.all([loadBrainPeople().then((people) => people && assignStores(people)), connected ? listBrainKeys() : null, connected ? getBrainDepartments() : null]);
  const header = (
    <PageHeader eyebrow="ADMIN" title="Company Brain">
      {access.approve && <BrainTabs current="links" />}
    </PageHeader>
  );
  if (!found) {
    return (
      <>
        {header}
        <Card><p className="m-0 text-sm">The Company Brain links could not be loaded just now. Please try again in a minute.</p></Card>
      </>
    );
  }
  const { rows, missing } = found;
  const live = brain?.ok ? brain.keys.filter((k) => k.live) : null;
  const known = new Set(rows.map((r) => r.link?.key_id));
  const notice = !connected
    ? "Company Brain is not connected yet: BRAIN_URL and BRAIN_LEADERSHIP_KEY need to be set. Links cannot be created or revoked until then."
    : brain && !brain.ok
      ? `${brain.message} The statuses below are the Hub's own record.`
      : catalog && !catalog.ok
        ? `The departments could not be loaded, so links cannot be created or changed yet. ${catalog.message}`
        : null;
  // Passed to the browser, so only what the page needs.
  const offered = catalog?.ok ? { departments: catalog.departments, private: catalog.private, rooms: catalog.rooms } : undefined;
  return (
    <>
      {header}
      <BrainLinks
        initial={rows.map((r) => toBrainPerson(r, live && new Map(live.map((k) => [k.id, k.access])), offered)).filter(isListed)}
        connected={connected}
        catalog={offered ?? { departments: [], private: [], rooms: {} }}
        builtIn={(live ?? []).filter((k) => k.builtIn).map(({ id, name, access }) => ({ id, name, access }))}
        notice={notice ?? missing}
        madeElsewhere={(live ?? []).filter((k) => !k.builtIn && !known.has(k.id)).map((k) => k.name)}
      />
    </>
  );
}
