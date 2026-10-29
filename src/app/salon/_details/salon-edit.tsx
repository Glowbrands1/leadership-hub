"use client";

import { SALON_FIELDS, validateSalonChanges, type FieldDef } from "@/lib/salon/edit";
import type { RowMeta, Salon } from "@/lib/salon/types";
import { updateSalon } from "./actions";
import { EditableField } from "./edit-ui";

const valueOf = (f: FieldDef, s: Salon): string => {
  switch (f.key) {
    case "brand":
      return s.brandCode;
    case "address":
      return s.address;
    case "phone":
      return s.phone;
    case "sqft":
      return s.sqft ?? "";
    case "asOf":
      return s.asOf;
    case "sheet":
      return s.sheet;
    case "tvCounter":
      return s.tv?.counter ?? "";
    case "tvLobby":
      return s.tv?.lobby ?? "";
    case "tvNote":
      return s.tv?.note ?? "";
    default:
      return s.removedNote ?? "";
  }
};

/** The salon's header facts, TV sizes and removed-beds note; shown on the Overview while Edit is on. */
export function SalonEditor({ s, meta }: { s: Salon; meta: RowMeta }) {
  return (
    <div className="card" style={{ marginBottom: 18 }} data-hub-addition="" data-testid={`salon-${s.code}-editor`}>
      <h3>Edit salon facts</h3>
      <div className="ed-fields" style={{ borderTop: 0, marginTop: 0, paddingTop: 0 }}>
        {SALON_FIELDS.map((f) => (
          <EditableField
            key={f.key}
            testPrefix={`salon-${s.code}`}
            field={f}
            initial={valueOf(f, s)}
            shown={valueOf(f, s) || "—"}
            version={meta.version}
            validate={validateSalonChanges}
            save={(expectedVersion, changes) => updateSalon({ code: s.code, expectedVersion, changes })}
            history={{ table: "salons", rowId: s.code }}
          />
        ))}
      </div>
    </div>
  );
}
