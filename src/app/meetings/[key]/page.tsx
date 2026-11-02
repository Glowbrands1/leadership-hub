import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { isMeetingKey, MEETING_KEYS } from "@/lib/meetings/config";
import { hubAuthEnabled } from "@/lib/hub-auth";
import { businessDate } from "@/lib/meetings/dueStatus";
import { getViewer, listMeetingPeople, listMyMeetings, loadMeeting } from "@/lib/meetings/data.server";
import { endMeetingAction, loadMeetingAction, saveMeetingAction } from "../actions";
import { MeetingView } from "../MeetingView";

export const metadata: Metadata = { title: "L10 Meeting" };

/** The five meetings are a fixed list, so the page shell can be prepared ahead; the meeting itself loads per request. */
export function generateStaticParams() {
  return MEETING_KEYS.map((key) => ({ key }));
}

export default function MeetingPage({ params }: { params: Promise<{ key: string }> }) {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the meeting…</p>}>
      <Meeting params={params} />
    </Suspense>
  );
}

/** "Sun, Nov 1" in the company's time zone (Central), so an evening meeting does not show tomorrow's date. */
const dateLabel = (d: Date) => new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" }).format(d);

async function Meeting({ params }: { params: Promise<{ key: string }> }) {
  await connection();
  const { key } = await params;
  if (!isMeetingKey(key)) notFound();

  const mine = await listMyMeetings();
  if (!mine.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">{mine.reason === "not-configured" ? "Sign in to open this meeting." : "The meeting could not be loaded just now. Please try again in a minute."}</p>
      </Card>
    );
  }
  // The database only lists meetings this person may open; anything else looks like a missing page.
  const info = mine.meetings.find((m) => m.key === key);
  if (!info) notFound();

  const loaded = await loadMeeting(key);
  if (!loaded.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">The meeting could not be loaded just now. Please try again in a minute.</p>
      </Card>
    );
  }
  const [viewer, mentionPeople] = await Promise.all([getViewer(), listMeetingPeople(key)]);
  return <MeetingView mentionPeople={mentionPeople} info={info} initial={loaded.loaded} save={saveMeetingAction} end={endMeetingAction} load={loadMeetingAction} viewer={viewer} canSignOut={hubAuthEnabled(process.env)} dateLabel={dateLabel(new Date())} serverTime={new Date().getTime()} today={businessDate()} />;
}
