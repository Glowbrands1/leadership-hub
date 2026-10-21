import type { Metadata } from "next";
import { Suspense } from "react";
import { SalonView } from "./SalonView";

export const metadata: Metadata = { title: "Salon Details" };

export default function SalonPage() {
  return (
    <Suspense>
      <SalonView />
    </Suspense>
  );
}
