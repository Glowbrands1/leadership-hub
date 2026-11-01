import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { MEMBERS, isMeetingKey } from "@/lib/meetings/config";
import { displayName } from "@/lib/meetings/doc";
import { listMyMeetings } from "@/lib/meetings/data.server";
import { canViewOrgChart } from "@/lib/meetings/orgAccess.server";

export const metadata: Metadata = { title: "L10 Meetings" };

export default function MeetingsPage() {
  return (
    <>
      <PageHeader eyebrow="L10 MEETINGS" title="Meetings">
        <Link href="/meetings/recaps" className="text-[13px] font-semibold text-bronze hover:underline">
          Meeting recaps &amp; to-dos →
        </Link>
        <Suspense fallback={null}>
          <OrgChartLink />
        </Suspense>
      </PageHeader>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading your meetings…</p>}>
        <MeetingList />
      </Suspense>
    </>
  );
}

/** Only people the database lets see the org chart (Leadership role, admins) get the link. */
async function OrgChartLink() {
  await connection();
  if (!(await canViewOrgChart())) return null;
  return (
    <Link href="/meetings/org-chart" className="text-[13px] font-semibold text-bronze hover:underline">
      Company org chart →
    </Link>
  );
}

/** Who the person is only exists at request time, so this is never prerendered. */
async function MeetingList() {
  await connection();
  const result = await listMyMeetings();
  return (
    <>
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
    </>
  );
}
