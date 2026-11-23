"use client";

import Link from "next/link";
import { BusinessPlan } from "@/app/meetings/_components/BusinessPlan";
import { PrintButton } from "@/app/meetings/_components/PrintButton";
import { statusText, useMeetingSync, type LoadFn, type SaveFn } from "@/app/meetings/useMeetingSync";
import { Button, Eyebrow, cx } from "@/components/ui";
import type { LoadedMeeting } from "@/lib/meetings/types";

/**
 * The company business plan: the Leadership meeting's Vision / Traction Organizer, edited in place with
 * the same version-checked save, merge and honest status as the meeting page. Printing = Export PDF.
 */
export function PlanEditor({ meetingKey, meetingName, initial, save, load, serverTime, today, debounceMs, pollMs }: {
  meetingKey: string;
  meetingName: string;
  initial: LoadedMeeting;
  save: SaveFn;
  load: LoadFn;
  serverTime?: number;
  today: string;
  debounceMs?: number;
  pollMs?: number;
}) {
  const { doc, edit, status, retry } = useMeetingSync({ meetingKey, initial, save, load, serverTime, debounceMs, pollMs });
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Eyebrow>BUSINESS PLAN</Eyebrow>
          <h1 className="m-0 mt-0.5 text-[26px] font-bold">Business Plan</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PrintButton />
          <Link href={`/meetings/${meetingKey}`} className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-bronze-deep hover:underline print:hidden">
            Open the {meetingName}
          </Link>
          <p role="status" aria-live="polite" data-testid="save-status" data-status={status.kind} className={cx("m-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold print:hidden", status.kind === "failed" ? "bg-warn text-warn-ink" : "bg-cream text-muted")}>
            {statusText(status)}
            {status.kind === "failed" && (
              <Button variant="link" className="ml-2" onClick={retry}>
                Try again
              </Button>
            )}
          </p>
        </div>
      </header>
      <p className="m-0 hidden text-sm print:block">{`Business Plan · printed ${today}`}</p>
      <div>
        <BusinessPlan meetingName={meetingName} doc={doc} edit={edit} today={today} />
      </div>
    </>
  );
}
