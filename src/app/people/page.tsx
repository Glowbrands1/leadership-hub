import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, PageHeader } from "@/components/ui";
import { viewerIsAdmin } from "@/lib/access.server";
import { loadPeople } from "@/lib/people/data.server";
import { peoplePageOn } from "@/lib/people/types";
import { changeDistrictAction, moveScorecardAction, resetHubPasswordAction, savePersonAction } from "./actions";
import { PeopleScreen } from "./PeopleScreen";

export const metadata: Metadata = { title: "People" };

export default function PeoplePage() {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading people…</p>}>
      <People />
    </Suspense>
  );
}

/** Hub admins only: for anyone else, and until PEOPLE_PAGE is on, there is no such page. The database checks again. */
async function People() {
  await connection();
  if (!peoplePageOn(process.env) || !(await viewerIsAdmin())) notFound();
  const res = await loadPeople();
  if (!res.ok) {
    if (res.reason === "forbidden") notFound();
    return (
      <>
        <PageHeader title="People" />
        <Card>
          <p className="m-0 text-sm">{res.reason === "not-set-up" ? "This page is not set up yet: its database update has not been run." : "The people list could not be loaded just now. Please try again in a minute."}</p>
        </Card>
      </>
    );
  }
  return <PeopleScreen data={res.data} save={savePersonAction} resetPassword={resetHubPasswordAction} changeDistrict={changeDistrictAction} moveScorecard={moveScorecardAction} />;
}
