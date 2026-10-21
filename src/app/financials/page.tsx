import type { Metadata } from "next";
import { FinancialsView } from "./FinancialsView";

export const metadata: Metadata = { title: "Financials" };

export default function FinancialsPage() {
  return <FinancialsView />;
}
