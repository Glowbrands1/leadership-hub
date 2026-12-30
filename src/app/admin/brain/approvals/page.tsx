import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/ui";
import { viewerBrainAccess } from "@/lib/brain/data.server";
import { BrainTabs } from "../BrainTabs";
import { loadApprovalsAction } from "./actions";
import { Approvals } from "./Approvals";

export const metadata: Metadata = { title: "Approvals · Company Brain" };

export default function ApprovalsPage() {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading…</p>}>
      <Gate />
    </Suspense>
  );
}

async function Gate() {
  if (!(await viewerBrainAccess()).approve) notFound();
  return (
    <>
      <PageHeader eyebrow="ADMIN" title="Company Brain">
        <BrainTabs current="approvals" />
      </PageHeader>
      <Suspense fallback={<p className="m-0 text-sm text-muted">Asking Company Brain what is waiting…</p>}>
        <Board />
      </Suspense>
    </>
  );
}

async function Board() {
  return <Approvals initial={await loadApprovalsAction()} />;
}
