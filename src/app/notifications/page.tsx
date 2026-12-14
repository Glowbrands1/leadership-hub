import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { listNotifications } from "@/lib/notifications/data.server";
import { NotificationsView } from "./NotificationsView";

/** The server's clock, read outside render (React forbids Date.now() while rendering). */
async function serverNow(): Promise<number> {
  return Date.now();
}

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsPage() {
  return (
    <>
      <PageHeader eyebrow="LEADERSHIP HUB" title="Notifications" />
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading notifications…</p>}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  await connection();
  const result = await listNotifications({ limit: 100 });
  if (!result.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">
          {result.reason === "not-configured"
            ? "Sign in to see notifications. They load from the Leadership Hub database, which is not connected in this environment."
            : "Notifications could not be loaded just now. Please try again in a minute."}
        </p>
      </Card>
    );
  }
  const now = await serverNow();
  return <NotificationsView initial={result.notifications} now={now} quiet={result.quiet} />;
}
