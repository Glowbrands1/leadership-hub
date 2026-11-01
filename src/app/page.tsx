import { connection } from "next/server";
import { Suspense } from "react";
import { meetingsSummaryForHome } from "@/lib/meetings/home.server";
import { HomeView } from "./_home/HomeView";

export default function HomePage() {
  return (
    <Suspense>
      {/* The page shows at once with its original numbers; the meetings data replaces them when it is available. */}
      <Suspense fallback={<HomeView />}>
        <HomeWithMeetings />
      </Suspense>
    </Suspense>
  );
}

async function HomeWithMeetings() {
  await connection();
  const meetings = await meetingsSummaryForHome();
  return <HomeView meetings={meetings} />;
}
