import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportRoute } from "./ImportRoute";

export const metadata: Metadata = { title: "Import source data" };

export default function ImportPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
      <ImportRoute />
    </Suspense>
  );
}
