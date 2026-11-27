import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { viewerIsAdmin } from "@/lib/access.server";
import { summarizeChange } from "@/lib/meetings/changes";
import { MEETING_KEYS, isMeetingKey } from "@/lib/meetings/config";
import { getVersionRange, listHistory, listMyMeetings } from "@/lib/meetings/data.server";
import { formatCentral } from "@/lib/meetings/when";
import { HistoryList } from "../../_components/HistoryList";
import { restoreVersionAction } from "../../history-actions";
import { NotAttendee } from "../NotAttendee";

export const metadata: Metadata = { title: "Version history" };
const PAGE = 25;

export function generateStaticParams() {
  return MEETING_KEYS.map((key) => ({ key }));
}

export default function HistoryPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the version history…</p>}>
      <History params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function History({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { key } = await params;
  if (!isMeetingKey(key)) notFound();
  const mine = await listMyMeetings();
  if (!mine.ok) return <Message>{mine.reason === "not-configured" ? "Sign in to see the version history." : "The version history could not be loaded just now. Please try again in a minute."}</Message>;
  // Same gate as the meeting itself: a meeting you cannot open has no history page either ("You are not an attendee").
  const info = mine.meetings.find((m) => m.key === key);
  if (!info) return <NotAttendee />;

  const sp = await searchParams;
  const raw = Array.isArray(sp.before) ? sp.before[0] : sp.before;
  const before = raw && /^\d{1,9}$/.test(raw) ? Number(raw) : undefined;
  const list = await listHistory(key, PAGE, before);
  if (!list.ok) return <Message>The version history could not be loaded just now. Please try again in a minute.</Message>;
  const rows = list.rows;
  if (rows.length === 0) return <Message>No versions have been saved yet.</Message>;

  // One call for this page's versions plus the one before the oldest, to say what changed between neighbours.
  const newest = rows[0].version;
  const oldest = rows[rows.length - 1].version;
  const range = await getVersionRange(key, Math.max(1, oldest - 1), newest);
  const docs = range.ok ? range.docs : new Map<number, Record<string, unknown>>();
  const [admin, currentVersion] = [await viewerIsAdmin(), rows.find((r) => r.isCurrent)?.version ?? 0];

  const entries = rows.map((r) => {
    const doc = docs.get(r.version);
    const prev = r.version === 1 ? undefined : docs.get(r.version - 1);
    const summary = r.isImport ? "" : doc ? summarizeChange(prev ?? (r.version === 1 ? undefined : null), doc) : "Details not available";
    return { row: r, summary, when: formatCentral(r.savedAt) };
  });
  return <HistoryList meetingKey={key} meetingName={info.name} entries={entries} admin={admin} currentVersion={currentVersion} olderBefore={oldest > 1 && rows.length === PAGE ? oldest : null} restore={restoreVersionAction} />;
}

function Message({ children }: { children: string }) {
  return (
    <Card>
      <p className="m-0 text-sm">{children}</p>
    </Card>
  );
}
