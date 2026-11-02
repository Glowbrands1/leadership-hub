import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader, tableClass, numClass } from "@/components/ui";
import { formatCentral } from "@/lib/meetings/when";
import { listTrackerHistory } from "@/lib/tracker/data.server";

export const metadata: Metadata = { title: "Tracker history" };

/** Joins class names (ui.tsx's cx is a client function, which a server component cannot call). */
const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

export default function TrackerHistoryPage() {
  return (
    <>
      <PageHeader eyebrow="TRACKER" title="Tracker history">
        <Link href="/meetings/tracker" className="inline-flex min-h-11 items-center text-[13px] font-semibold text-bronze-deep hover:underline">
          ← Quarterly Tracker
        </Link>
      </PageHeader>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the history…</p>}>
        <History />
      </Suspense>
    </>
  );
}

/** Every saved version of the tracker, newest first. Opening one shows it read-only, with Restore for admins. */
async function History() {
  await connection();
  const list = await listTrackerHistory(100);
  if (!list.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">{list.reason === "forbidden" ? "The tracker is limited to the Leadership team." : list.reason === "not-configured" ? "Sign in to see the tracker history." : "The history could not be loaded just now. Please try again in a minute."}</p>
      </Card>
    );
  }
  if (!list.rows.length) {
    return (
      <Card>
        <p className="m-0 text-sm">Nothing has been saved yet.</p>
      </Card>
    );
  }
  return (
    <Card className="overflow-x-auto p-0">
      <table className={cx(tableClass, "min-w-[520px]")} aria-label="Saved versions">
        <thead>
          <tr>
            <th scope="col" className={numClass}>Version</th>
            <th scope="col">Saved</th>
            <th scope="col">By</th>
            <th scope="col">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.rows.map((r) => (
            <tr key={r.version} data-testid="tracker-version">
              <td className={numClass}>{r.version}</td>
              <td>
                {formatCentral(r.savedAt)}
                {r.isCurrent && <span className="ml-2 rounded-full bg-ok px-2 py-0.5 text-[11px] font-bold">Current</span>}
              </td>
              <td>{r.savedByName ?? "—"}</td>
              <td>
                <Link href={r.isCurrent ? "/meetings/tracker" : `/meetings/tracker/history/${r.version}`} className="inline-flex min-h-11 items-center font-semibold text-bronze-deep hover:underline">
                  {r.isCurrent ? "Open" : `View version ${r.version}`}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
