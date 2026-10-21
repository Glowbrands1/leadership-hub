import type { Metadata } from "next";
import { BusinessPlanView } from "./BusinessPlanView";

export const metadata: Metadata = { title: "Business Plan" };

export default function BusinessPlanPage() {
  return <BusinessPlanView />;
}
