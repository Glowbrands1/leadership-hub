import type { Metadata } from "next";
import { OrgChartView } from "./OrgChartView";

export const metadata: Metadata = { title: "Org Chart" };

export default function OrgChartPage() {
  return <OrgChartView />;
}
