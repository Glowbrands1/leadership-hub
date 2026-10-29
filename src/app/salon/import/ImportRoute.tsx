import { connection } from "next/server";
import { loadEditContext } from "@/lib/salon/data.server";
import { salonFontVariables } from "../_details/fonts";
import "../_details/salon-details.css";
import { ImportScreen } from "./ImportScreen";

/** Administrators only: reviewing and applying a new set of source data. The database checks the role on every call. */
export async function ImportRoute() {
  await connection();
  const { isAdmin } = await loadEditContext();
  return (
    <div className={`stc ${salonFontVariables}`} data-testid="import-page">
      <div className="main" style={{ padding: 24 }}>
        <p>
          <a href="/salon">← Salon Details</a>
        </p>
        {isAdmin ? (
          <ImportScreen />
        ) : (
          <div className="soon-card">
            <span className="tag">Administrators only</span>
            <h3>Import source data</h3>
            <p>Only a Leadership Hub administrator can import a new set of source data. Sign in with an administrator account.</p>
          </div>
        )}
      </div>
    </div>
  );
}
