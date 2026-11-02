import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { loadMeetingAction, saveMeetingAction } from "@/app/meetings/actions";
import { Card, Eyebrow } from "@/components/ui";
import { listMyMeetings, loadMeeting } from "@/lib/meetings/data.server";
import { businessDate } from "@/lib/meetings/dueStatus";
import { PlanEditor } from "./PlanEditor";

export const metadata: Metadata = { title: "Business Plan" };

const PLAN_MEETING = "leadership";

export default function BusinessPlanPage() {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the business plan…</p>}>
      <Plan />
    </Suspense>
  );
}

function Notice({ children }: { children: string }) {
  return (
    <>
      <header>
        <Eyebrow>BUSINESS PLAN</Eyebrow>
        <h1 className="m-0 mt-0.5 text-[26px] font-bold">Business Plan</h1>
      </header>
      <Card>
        <p className="m-0 text-sm">{children}</p>
      </Card>
    </>
  );
}

/**
 * The plan is the Leadership meeting's own document, so the database's rule for that meeting decides who may
 * read and edit it (Leadership role, hub admin). Anyone else sees a plain message and no plan text.
 */
async function Plan() {
  await connection();
  const mine = await listMyMeetings();
  if (!mine.ok) {
    return <Notice>{mine.reason === "not-configured" ? "Sign in to see the business plan. It loads from the Leadership Hub database, which is not connected in this environment." : "The business plan could not be loaded just now. Please try again in a minute."}</Notice>;
  }
  const info = mine.meetings.find((m) => m.key === PLAN_MEETING);
  if (!info) return <Notice>The business plan is limited to the Leadership team. Ask a Leadership Hub admin if you need access.</Notice>;
  const loaded = await loadMeeting(PLAN_MEETING);
  if (!loaded.ok) return <Notice>The business plan could not be loaded just now. Please try again in a minute.</Notice>;
  return (
    <PlanEditor
      meetingKey={PLAN_MEETING}
      meetingName={info.name}
      initial={loaded.loaded}
      save={saveMeetingAction}
      load={loadMeetingAction}
      serverTime={new Date().getTime()}
      today={businessDate()}
    />
  );
}
