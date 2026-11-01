import { connection } from "next/server";
import { Card } from "@/components/ui";
import { ORG_ROLES } from "@/lib/data/org";
import { canViewOrgChart } from "@/lib/meetings/orgAccess.server";
import { buildOrgTree } from "@/lib/meetings/orgTree";
import { OrgChartTree } from "./OrgChartTree";

/**
 * Server component. The seat data is only read and the tree only built after the database says yes
 * (l10_can_view_org_chart); a person without the role gets the no-access card and no seat names.
 */
export async function OrgChartGate() {
  await connection();
  if (!(await canViewOrgChart())) {
    return (
      <Card aria-label="Access restricted">
        <h2 className="m-0 text-lg font-bold">Access restricted</h2>
        <p className="m-0 mt-1 text-sm text-muted">The org chart is limited to the leadership team.</p>
      </Card>
    );
  }
  const tree = buildOrgTree(ORG_ROLES);
  if (!tree) return null;
  return <OrgChartTree root={tree} />;
}
