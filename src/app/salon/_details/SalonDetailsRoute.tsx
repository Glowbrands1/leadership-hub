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
    const loginCenter = process.env.LEADERSHIP_HUB_LOGIN_URL;
    const [tag, reason] =
      result.status === "signin"
        ? ["Sign in required", "Salon Details is available to signed-in leadership users."]
        : result.status === "forbidden"
          ? ["No access", "Your account does not have access to Salon Details. Ask a Leadership Hub administrator to grant it."]
          : result.status === "missing"
            ? ["Not available", "The Salon Details dataset is not available in this environment."]
            : result.status === "blocked"
              ? ["Not available", result.reason]
              : ["Not available", `The Salon Details dataset could not be read: ${result.reason}`];
    return (
      <div className={`stc ${salonFontVariables}`} data-testid="salon-details-unavailable" data-status={result.status}>
        <div className="main">
          <div className="soon-card">
            <span className="tag">{tag}</span>
            <h3>Salon Details</h3>
            <p>{reason}</p>
            {result.status === "signin" && loginCenter ? (
              <p>
                <a href={loginCenter} style={{ color: "var(--accent)", fontWeight: 600 }}>
                  Sign in to the Leadership Hub →
                </a>
              </p>
            ) : null}
          </div>
        </div>
      </div>
    );
  }
  return <SalonDetailsApp data={result.data} today={todayInCentral()} className={salonFontVariables} />;
}
