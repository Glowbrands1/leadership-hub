import { connection } from "next/server";
import { todayInCentral } from "@/lib/salon/calc";
import { loadSalonDataset } from "@/lib/salon/data.server";
import { salonFontVariables } from "./fonts";
import { SalonDetailsApp } from "./SalonDetailsApp";
import "./salon-details.css";

/**
 * Server side of the migrated Salon Details page. Runs per request (never
 * prerendered), so the private dataset is read at request time and is never
 * baked into a static page or asset.
 */
export async function SalonDetailsRoute() {
  await connection();
  const result = await loadSalonDataset();
  if (result.status !== "ok") {
    const reason =
      result.status === "missing"
        ? "The Salon Details dataset is not available in this environment."
        : result.status === "blocked"
          ? result.reason
          : `The Salon Details dataset could not be read: ${result.reason}`;
    return (
      <div className={`stc ${salonFontVariables}`} data-testid="salon-details-unavailable">
        <div className="main">
          <div className="soon-card">
            <span className="tag">Not available</span>
            <h3>Salon Details</h3>
            <p>{reason}</p>
          </div>
        </div>
      </div>
    );
  }
  return <SalonDetailsApp data={result.data} today={todayInCentral()} className={salonFontVariables} />;
}
