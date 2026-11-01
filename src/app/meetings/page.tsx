import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { MEMBERS, isMeetingKey } from "@/lib/meetings/config";
import { displayName } from "@/lib/meetings/doc";
import { listMyMeetings } from "@/lib/meetings/data.server";
import { passwordNeverChanged, viewerIsManagerOnly } from "@/lib/access.server";
import { canViewOrgChart } from "@/lib/meetings/orgAccess.server";

export const metadata: Metadata = { title: "L10 Meetings" };

export default function MeetingsPage() {
  return (
    <>
      <PageHeader eyebrow="L10 MEETINGS" title="Meetings">
        <Link href="/meetings/recaps" className="text-[13px] font-semibold text-bronze hover:underline">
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
  const [result, orgChart, managerOnly] = await Promise.all([listMyMeetings(), canViewOrgChart(), viewerIsManagerOnly()]);
  // Business Plan is the Leadership meeting's own plan (and /business-plan is not open to meetings-only people).
  const businessPlan = result.ok && !managerOnly && result.meetings.some((m) => m.key === "leadership");
  // A reminder for meetings-only people who are still on the password an administrator set for them.
  const remind = managerOnly && (await passwordNeverChanged());
  return (
    <>
      {remind && (
        <p role="note" data-testid="change-password-reminder" className="m-0 rounded-lg bg-sunny px-4 py-3 text-sm">
          Please change your temporary password.{" "}
          <Link href="/account/password" className="font-semibold text-bronze underline">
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
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4 p-0">
          {result.meetings.map((m) => (
            <li key={m.key}>
              <Card aria-label={m.name} className="flex h-full flex-col gap-3">
                <div>
                  <h2 className="m-0 text-lg font-bold">{m.name}</h2>
                  <p className="m-0 text-sm text-muted">
                    {m.team} · {m.cadence}
                  </p>
                </div>
                <p className="m-0 text-sm">{m.description}</p>
                {isMeetingKey(m.key) && (
                  <ul aria-label="Members" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                    {MEMBERS[m.key].map((p) => (
                      <li key={p} title={displayName(p)} className="rounded-full bg-cream px-2.5 py-0.5 text-xs font-semibold">
                        {p}
                      </li>
                    ))}
                  </ul>
                )}
                <ButtonLink variant="primary" href={`/meetings/${m.key}`} className="mt-auto self-start" aria-label={`Open ${m.name}`}>
                  Open meeting
                </ButtonLink>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {result.ok && (businessPlan || orgChart) && (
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
