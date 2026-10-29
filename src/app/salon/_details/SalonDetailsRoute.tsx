import { cookies } from "next/headers";
import { connection } from "next/server";
import { todayInCentral } from "@/lib/salon/calc";
import { loadEditContext, loadSalonDataset } from "@/lib/salon/data.server";
import { GATE_COOKIE, salonAccess } from "@/lib/salon/gate.server";
import { salonFontVariables } from "./fonts";
import { SalonDetailsApp } from "./SalonDetailsApp";
import { SalonUnlock } from "./SalonUnlock";
import "./salon-details.css";

/**
 * Server side of the migrated Salon Details page. Runs per request (never
 * prerendered), so the private dataset is read at request time and is never
 * baked into a static page or asset.
 */
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function SalonDetailsRoute({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  // The password check comes first: until it passes, no salon data is loaded at all.
  const access = salonAccess(process.env, (await cookies()).get(GATE_COOKIE)?.value);
  if (access.status !== "open") {
    return (
      <div className={`stc ${salonFontVariables}`} data-testid="salon-details-unavailable" data-status={access.status}>
        <div className="main">
          {access.status === "locked" ? (
            <SalonUnlock {...unlockProps(await searchParams)} />
          ) : (
            <div className="soon-card">
              <span className="tag">Not available</span>
              <h3>Salon Details</h3>
              <p>{access.reason}</p>
            </div>
          )}
        </div>
      </div>
    );
  }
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
  const { canEdit, isAdmin, names } = await loadEditContext();
  return <SalonDetailsApp data={result.data} today={todayInCentral()} className={salonFontVariables} sample={result.sample} canEdit={canEdit} isAdmin={isAdmin} filesEnabled={process.env.SALON_DATA_SOURCE === "supabase"} names={names} />;
}

/** The prompt returns to the view that was asked for, minus the failed-attempt marker. */
function unlockProps(params: Record<string, string | string[] | undefined>) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (k !== "unlock" && typeof v === "string") query.set(k, v);
  const q = query.toString();
  return { failed: params.unlock === "failed", lockedOut: params.unlock === "locked", returnTo: q ? `/salon?${q}` : "/salon" };
}
