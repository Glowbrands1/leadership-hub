"use client";

import { HVAC_FIELDS, validateHvacChanges, type FieldDef } from "@/lib/salon/edit";
import type { HvacUnit, RowMeta } from "@/lib/salon/types";
import { updateHvacUnit } from "./actions";
import { EditableField } from "./edit-ui";

const initialOf = (f: FieldDef, u: HvacUnit): string | boolean => {
  const v = u[f.key as keyof HvacUnit];
  return f.kind === "boolean" ? v === true : v === "" || v == null ? "" : String(v);
};

const shownOf = (f: FieldDef, u: HvacUnit) => {
  const v = u[f.key as keyof HvacUnit];
  if (f.kind === "boolean") return v ? "Yes" : "No";
  return v === "" || v == null ? "—" : String(v);
};

/** Every editable field of one unit, shown while Edit is on. */
export function HvacEditor({ id, unit, meta }: { id: string; unit: HvacUnit; meta: RowMeta }) {
  return (
    <div className="ed-fields" data-testid={`hvac-${id}-editor`}>
      {HVAC_FIELDS.map((f) => (
        <EditableField
          key={f.key}
          testPrefix={`hvac-${id}`}
          field={f}
          initial={initialOf(f, unit)}
          shown={shownOf(f, unit)}
          version={meta.version}
          validate={validateHvacChanges}
          save={(expectedVersion, changes) => updateHvacUnit({ id, expectedVersion, changes })}
        />
      ))}
    </div>
  );
}
