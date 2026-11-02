import { redirect } from "next/navigation";

/**
 * The first report was Leadership-only at /meetings/report. Each meeting now has its own report at
 * /meetings/<key>/report; links already shared to the old address keep working and land on the Leadership one
 * (that page still checks access, like every meeting page).
 */
export default function OldReportPage() {
  redirect("/meetings/leadership/report");
}
