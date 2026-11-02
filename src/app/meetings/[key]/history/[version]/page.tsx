import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { businessDate } from "@/lib/meetings/dueStatus";
import { isMeetingKey } from "@/lib/meetings/config";
import { getVersion, getViewer, listHistory, listMeetingPeople, listMyMeetings } from "@/lib/meetings/data.server";
import { formatCentral } from "@/lib/meetings/when";
import { MeetingView } from "../../../MeetingView";

export const metadata: Metadata = { title: "Version history" };

export function generateStaticParams() {
  return ["leadership", "stc-dm", "bcs-dm", "bcs-gm", "maintenance"].map((key) => ({ key, version: "1" }));
}

export default function VersionPage({ params }: { params: Promise<{ key: string; version: string }> }) {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading this version…</p>}>
      <Version params={params} />
    </Suspense>
  );
}

async function Version({ params }: { params: Promise<{ key: string; version: string }> }) {
  await connection();
  const { key, version: raw } = await params;
  if (!isMeetingKey(key) || !/^\d{1,9}$/.test(raw) || Number(raw) < 1) notFound();
  const version = Number(raw);
  const mine = await listMyMeetings();
  if (!mine.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">{mine.reason === "not-configured" ? "Sign in to see this version." : "This version could not be loaded just now. Please try again in a minute."}</p>
      </Card>
    );
  }
  // Same role gate as the meeting itself.
  const info = mine.meetings.find((m) => m.key === key);
  if (!info) notFound();

  const [old, row, viewer, mentionPeople] = await Promise.all([getVersion(key, version), listHistory(key, 1, version + 1), getViewer(), listMeetingPeople(key)]);
  if (!old.ok || !row.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">This version could not be loaded just now. Please try again in a minute.</p>
      </Card>
    );
  }
  if (!old.doc) notFound();
  const savedAt = row.rows.find((r) => r.version === version)?.savedAt;
  return (
    <MeetingView
      mentionPeople={mentionPeople}
      info={info}
      initial={{ version, updatedAt: savedAt ?? null, doc: old.doc }}
      viewer={viewer}
      pollMs={0}
      // Overdue / due soon are judged as of the day that version was saved, so an old version reads as it did then.
      today={businessDate(savedAt ? new Date(savedAt) : new Date())}
      readOnly={{ version, savedAtLabel: formatCentral(savedAt), historyHref: `/meetings/${key}/history` }}
    />
  );
}
