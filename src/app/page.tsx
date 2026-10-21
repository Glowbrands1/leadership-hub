import { Suspense } from "react";
import { HomeView } from "./_home/HomeView";

export default function HomePage() {
  return (
    <Suspense>
      <HomeView />
    </Suspense>
  );
}
