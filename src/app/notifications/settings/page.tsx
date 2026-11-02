import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { getPrefs } from "@/lib/notifications/data.server";
import { SettingsForm } from "./SettingsForm";

export const metadata: Metadata = { title: "Notification settings" };

export default function NotificationSettingsPage() {
  return (
    <>
      <PageHeader eyebrow="LEADERSHIP HUB" title="Notification settings">
        <Link href="/notifications" className="inline-flex min-h-11 items-center text-[13px] font-semibold text-bronze-deep hover:underline">
          ← Notifications
        </Link>
      </PageHeader>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Loading settings…</p>}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  await connection();
  const prefs = await getPrefs();
  return (
    <Card className="max-w-[640px]">
      <p className="mt-0 text-sm text-[#555]">Choose what you are told about inside the Hub. You are never told about your own changes. Email and phone alerts are not part of this version.</p>
      {prefs ? <SettingsForm initial={prefs} /> : <p className="m-0 text-sm">Settings could not be loaded just now. Sign in, or try again in a minute.</p>}
    </Card>
  );
}
