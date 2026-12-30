import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { MeetingList as MeetingRows } from "./_components/MeetingList";
import { ArchivedMeetings } from "./_components/ArchivedMeetings";
import { listArchivedMeetings, listMyMeetings, loadAdditions, loadRemovals } from "@/lib/meetings/data.server";
import { passwordNeverChanged, viewerIsManagerOnly } from "@/lib/access.server";
import { canViewOrgChart } from "@/lib/meetings/orgAccess.server";

export const metadata: Metadata = { title: "L10 Meetings" };

export default function MeetingsPage() {
  return (
    <>
      <PageHeader eyebrow="L10 MEETINGS" title="Meetings">
        <Link href="/meetings/recaps" className="text-[13px] font-semibold text-bronze-deep hover:underline">
          Meeting recaps &amp; to-dos →
        </Link>
      </PageHeader>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading your meetings…</p>}>
        <MeetingList />
      </Suspense>
    </>
  );
}

/** Who the person is only exists at request time, so this is never prerendered. */
async function MeetingList() {
  await connection();
  const [result, orgChart, managerOnly, removals, archived, additions] = await Promise.all([listMyMeetings(), canViewOrgChart(), viewerIsManagerOnly(), loadRemovals(), listArchivedMeetings(), loadAdditions()]);
  // Business Plan is the Leadership meeting's own plan (and /business-plan is not open to meetings-only people).
  const businessPlan = result.ok && !managerOnly && result.meetings.some((m) => m.key === "leadership");
  // The tracker is for the Leadership meeting's members (the database also lets hub admins in); it lives under
  // /meetings so meetings-only Leadership members can open it too.
  const tracker = result.ok && result.meetings.some((m) => m.key === "leadership");
  // A reminder for meetings-only people who are still on the password an administrator set for them.
  const remind = managerOnly && (await passwordNeverChanged());
  return (
    <>
      {remind && (
        <p role="note" data-testid="change-password-reminder" className="m-0 rounded-lg bg-sunny px-4 py-3 text-sm">
          Please change your temporary password.{" "}
          <Link href="/account/password" className="font-semibold text-bronze-deep underline">
            Change it now
          </Link>
        </p>
      )}
      {!result.ok ? (
        <Card>
          <p className="m-0 text-sm">
            {result.reason === "not-configured"
              ? "Sign in to open your meetings. Meetings load from the Leadership Hub database, which is not connected in this environment."
              : "The meetings could not be loaded just now. Please try again in a minute."}
          </p>
        </Card>
      ) : result.meetings.length === 0 ? (
        <Card>
          <p className="m-0 text-sm">You are not on any meeting yet. Ask a Leadership Hub admin to add you.</p>
        </Card>
      ) : (
        <MeetingRows meetings={result.meetings} removals={removals ?? undefined} additions={additions} />
      )}
      <ArchivedMeetings meetings={archived} />
      {result.ok && (businessPlan || orgChart || tracker) && (
        <section aria-label="Reference" className="flex flex-col gap-3">
          <h2 className="m-0 text-sm font-bold tracking-[0.06em] text-muted">REFERENCE</h2>
          <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4 p-0">
            {businessPlan && (
              <li>
                <Card aria-label="Business Plan" className="flex h-full flex-col gap-3">
                  <h3 className="m-0 text-lg font-bold">Business Plan</h3>
                  <p className="m-0 text-sm">Core values, 10-year target, 3-year picture, and 1-year plan. Also a reference tab inside every meeting.</p>
                  <ButtonLink variant="primary" href="/business-plan" className="mt-auto self-start" aria-label="Open the Business Plan">
                    Open
                  </ButtonLink>
                </Card>
              </li>
            )}
            {tracker && (
              <li>
                <Card aria-label="Quarterly Tracker" className="flex h-full flex-col gap-3">
                  <h3 className="m-0 text-lg font-bold">Quarterly Tracker</h3>
                  <p className="m-0 text-sm">Quarterly measurables against the year&apos;s targets, with pace, and rock completion by quarter.</p>
                  <ButtonLink variant="primary" href="/meetings/tracker" className="mt-auto self-start" aria-label="Open the Quarterly Tracker">
                    Open
                  </ButtonLink>
                </Card>
              </li>
            )}
            {orgChart && (
              <li>
                <Card aria-label="Org Chart" className="flex h-full flex-col gap-3">
                  <h3 className="m-0 text-lg font-bold">Org Chart</h3>
                  <p className="m-0 text-sm">JB Associates leadership hierarchy. Visible to the Leadership team only.</p>
                  <ButtonLink variant="primary" href="/meetings/org-chart" className="mt-auto self-start" aria-label="Open the Org Chart">
                    Open
                  </ButtonLink>
                </Card>
              </li>
            )}
          </ul>
        </section>
      )}
    </>
  );
}
