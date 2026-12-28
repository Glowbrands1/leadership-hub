import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { NotAttendee } from "./NotAttendee";
import { bloomStyle, hasReference, isMeetingKey, MEETING_KEYS } from "@/lib/meetings/config";
import { hubAuthEnabled } from "@/lib/hub-auth";
import { businessDate } from "@/lib/meetings/dueStatus";
import { getViewer, listMyMeetings, listRecaps, loadMeeting, loadMeetingPeople, loadAdditions, loadOnlyAccess, loadRemovals, viewerIsHubAdmin } from "@/lib/meetings/data.server";
import { endMeetingAction, loadMeetingAction, saveMeetingAction, sendIssueAction } from "../actions";
import { MeetingTools } from "../MeetingTools";
import { MeetingView } from "../MeetingView";
import { effectiveAttendees } from "@/lib/meetings/doc";
import { loadMySchedules } from "@/lib/calendar/data.server";

export const metadata: Metadata = { title: "L10 Meeting" };

/** The five meetings are a fixed list, so the page shell can be prepared ahead; the meeting itself loads per request. */
export function generateStaticParams() {
  return MEETING_KEYS.map((key) => ({ key }));
}

type Search = Promise<{ view?: string | string[] }>;

export default function MeetingPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Search }) {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the meeting…</p>}>
      <Meeting params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** "Sun, Nov 1" in the company's time zone (Central), so an evening meeting does not show tomorrow's date. */
const dateLabel = (d: Date) => new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" }).format(d);

async function Meeting({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Search }) {
  await connection();
  const { key } = await params;
  // ?view=accountability / ?view=business-plan opens that reference view (a link from the org chart page).
  const asked = (await searchParams).view;
  const initialView = asked === "accountability" || asked === "business-plan" ? asked : undefined;
  if (!isMeetingKey(key)) notFound();
  // A meeting without the Reference views (the STC DM L10) refuses a link to one, like a missing page.
  if (initialView && !hasReference(key)) notFound();

  const mine = await listMyMeetings();
  if (!mine.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">{mine.reason === "not-configured" ? "Sign in to open this meeting." : "The meeting could not be loaded just now. Please try again in a minute."}</p>
      </Card>
    );
  }
  // The database only lists meetings this person may open (its attendees, and admins). A real meeting they may not open
  // says so in the owner's words, and shows nothing of it (src/lib/meetings/access.ts); an unknown key is not found above.
  const info = mine.meetings.find((m) => m.key === key);
  if (!info) return <NotAttendee />;

  const loaded = await loadMeeting(key);
  if (!loaded.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">The meeting could not be loaded just now. Please try again in a minute.</p>
      </Card>
    );
  }
  // A Bloom-style meeting (the DM L10s) shows "Last meeting's summary". A side load that fails leaves its part empty, and
  // the page says so ("Couldn't load ... refresh to try again") instead of looking like there is nothing (24 Nov 2026).
  // This meeting's schedule, for "Edit time" in the header (the owner, 2 Dec 2026: "Can we also set time inside the
  // meetings not just calendar"). When it cannot be read the header shows the cadence as before, without the button.
  const [viewer, people, recaps, schedules, removals, isAdmin, onlyAccess, additions] = await Promise.all([
    getViewer(),
    loadMeetingPeople(key),
    bloomStyle(key) ? listRecaps(key) : null,
    loadMySchedules().catch(() => ({ ok: false as const, reason: "unavailable" as const })),
    loadRemovals(),
    viewerIsHubAdmin(),
    loadOnlyAccess(key),
    loadAdditions(),
  ]);
  const removed = removals?.[key] ?? [];
  const added = additions[key] ?? [];
  const attendees = effectiveAttendees(key, [], removed, added).map((a) => a.name);
  // Without these reads (the database could not be read) the buttons are left out rather than shown on a guess.
  const tools = removals && onlyAccess ? <MeetingTools meetingKey={key} meetingName={info.name} attendees={attendees} removed={removed} me={people.people.find((p) => p.id === viewer.id)?.name ?? ""} isAdmin={isAdmin} onlyAccess={onlyAccess} /> : null;
  const schedule = schedules.ok ? (schedules.meetings.find((s) => s.key === key) ?? null) : null;
  const mentionPeople = people.people;
  const loadProblems = [...(recaps && !recaps.ok ? ["the last meeting"] : []), ...(people.ok ? [] : ["the people list"])];
  return <MeetingView removed={removed} added={added} tools={tools} initialView={initialView} mentionPeople={mentionPeople} info={info} initial={loaded.loaded} save={saveMeetingAction} end={endMeetingAction} load={loadMeetingAction} viewer={viewer} canSignOut={hubAuthEnabled(process.env)} dateLabel={dateLabel(new Date())} serverTime={new Date().getTime()} today={businessDate()} recaps={recaps?.ok ? recaps.recaps : []} loadProblems={loadProblems} schedule={schedule} canEditSchedule={schedules.ok && schedules.canEdit} sendTargets={mine.meetings.filter((m) => m.key !== key).map((m) => ({ key: m.key, name: m.name }))} sendIssue={sendIssueAction} />;
}
