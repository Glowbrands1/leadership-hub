import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { todayInCentral } from "@/lib/salon/calc";
import { loadEditContext, loadSalonDataset } from "@/lib/salon/data.server";
import { GATE_COOKIE, salonAccess } from "@/lib/salon/gate.server";
import { movedLeaseHref } from "@/lib/salon/navigation";
import type { SalonDataset } from "@/lib/salon/types";
import { SalonDetailsApp } from "./SalonDetailsApp";
import { SalonUnlock } from "./SalonUnlock";
import "./salon-details.css";

/**
 * Server side of the migrated Salon Details page. Runs per request (never
 * prerendered), so the private dataset is read at request time and is never
 * baked into a static page or asset.
 */
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type Params = Record<string, string | string[] | undefined>;

export async function SalonDetailsRoute({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  // A salon's Lease and Documents tabs and the portfolio Leases tab moved to Leases → STC Lease Book.
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);
  const moved = movedLeaseHref(one(params.salon), one(params.tab));
  if (moved) redirect(moved);
  const gated = await loadGatedSalonData("Salon Details", unlockProps(params, "/salon"));
  if ("view" in gated) return gated.view;
  return <SalonDetailsApp {...gated} />;
}

export interface GatedSalonData {
  data: SalonDataset;
  today: string;
  sample: boolean;
  canEdit: boolean;
  isAdmin: boolean;
  filesEnabled: boolean;
  names: Record<string, string>;
}

/**
 * The password gate and the dataset read, shared by Salon Details and the STC Lease Book (Leases). Until the password
 * check passes no salon data is loaded at all; any page that is not open gets `view`, the message to show instead.
 */
export async function loadGatedSalonData(title: string, unlock: { failed: boolean; lockedOut: boolean; returnTo: string }): Promise<GatedSalonData | { view: ReactNode }> {
  await connection();
  const access = salonAccess(process.env, (await cookies()).get(GATE_COOKIE)?.value);
  if (access.status !== "open") {
    return {
      view: (
        <div className="stc" data-testid="salon-details-unavailable" data-status={access.status}>
          <div className="main">
            {access.status === "locked" ? (
              <SalonUnlock {...unlock} />
            ) : (
              <div className="soon-card">
                <span className="tag">Not available</span>
                <h3>{title}</h3>
                <p>{access.reason}</p>
              </div>
            )}
          </div>
        </div>
      ),
    };
  }
  const result = await loadSalonDataset();
  if (result.status !== "ok") {
    const loginCenter = process.env.LEADERSHIP_HUB_LOGIN_URL;
    const [tag, reason] =
      result.status === "signin"
        ? ["Sign in required", `${title} is available to signed-in leadership users.`]
        : result.status === "forbidden"
          ? ["No access", `Your account does not have access to ${title}. Ask a Leadership Hub administrator to grant it.`]
          : result.status === "missing"
            ? ["Not available", "The Salon Details dataset is not available in this environment."]
            : result.status === "blocked"
              ? ["Not available", result.reason]
              : ["Not available", `The Salon Details dataset could not be read: ${result.reason}`];
    return {
      view: (
        <div className="stc" data-testid="salon-details-unavailable" data-status={result.status}>
          <div className="main">
            <div className="soon-card">
              <span className="tag">{tag}</span>
              <h3>{title}</h3>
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
      ),
    };
  }
  const { canEdit, isAdmin, names } = await loadEditContext();
  return { data: result.data, today: todayInCentral(), sample: result.sample ?? false, canEdit, isAdmin, filesEnabled: process.env.SALON_DATA_SOURCE === "supabase", names };
}

/** The prompt returns to the view that was asked for, minus the failed-attempt marker. */
export function unlockProps(params: Params, path: string) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (k !== "unlock" && typeof v === "string") query.set(k, v);
  const q = query.toString();
  return { failed: params.unlock === "failed", lockedOut: params.unlock === "locked", returnTo: q ? `${path}?${q}` : path };
}
