"use client";

import { useRouter } from "next/navigation";
import { Reference } from "@/app/meetings/tracker/tabs/Reference";
import type { Vto } from "@/lib/meetings/types";
import { readTrackerV2 } from "@/lib/tracker/v2";

/** The Quarterly Tracker's Reference page, read-only here; its cascade tiles open the Quarterly Tracker. */
export function ReferenceView({ doc, plan, canEditPlan }: { doc: Record<string, unknown>; plan: Vto | null; canEditPlan: boolean }) {
  const router = useRouter();
  return <Reference doc={readTrackerV2(doc)} vto={plan} canEditPlan={canEditPlan} goTo={() => router.push("/meetings/tracker")} />;
}
