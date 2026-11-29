import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { loadMyCalendar, loadMySchedules } from "@/lib/calendar/data.server";
import { isMonth, monthGrid, monthOf } from "@/lib/calendar/range";
import { centralToday } from "@/lib/next-l10";
import { CalendarView } from "./CalendarView";

export const metadata: Metadata = { title: "Calendar" };

/**
 * The person's calendar (docs/calendar-design.md), a month at a time (?month=YYYY-MM): their upcoming L10s from the
 * Hub, plus their Ask Sunny and Ask Bubbles follow-ups, HR approvals and Google Reviews checks for the same email.
 * Each source decides what this person may see. One that fails shows a note and the rest still load. The page
 * refreshes itself every two minutes.
 */
export default function CalendarPage(props: PageProps<"/meetings/calendar">) {
  return (
    <>
      <PageHeader eyebrow="LEADERSHIP HUB" title="Calendar" />
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading your calendar…</p>}>
        <Calendar searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Calendar({ searchParams }: { searchParams: PageProps<"/meetings/calendar">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const today = centralToday();
  const month = isMonth(sp.month) ? sp.month : monthOf(today);
  const { from, to } = monthGrid(month);
  const [result, schedules] = await Promise.all([loadMyCalendar(from, to), loadMySchedules()]);
  if (!result.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">
          {result.reason === "not-configured"
            ? "Sign in to see your calendar. It loads from the Leadership Hub database, which is not connected in this environment."
            : "Your calendar could not be loaded just now. Please try again in a minute."}
        </p>
      </Card>
    );
  }
  // The meeting panel and "No day set" need the schedules; without them, meetings still show and link to the L10.
  const meetings = schedules.ok ? schedules.meetings : [];
  return <CalendarView key={month} view={result.view} month={month} today={today} meetings={meetings} canEditSchedules={schedules.ok && schedules.canEdit} />;
}
