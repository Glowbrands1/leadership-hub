"use client";

import { LEVELS } from "@/lib/salon/calc";
import { ROW_KINDS, lampsToLines, type FieldDef } from "@/lib/salon/edit";
import type { EquipmentModel, RowMeta } from "@/lib/salon/types";
import { AddRow, RemovedRows, RowEditor } from "./row-edit";

const LEVEL_ORDER = ["l4", "vpro", "l3", "l2", "l1", "spa"] as const;
const levelOptions = LEVEL_ORDER.map((k) => ({ value: k, label: LEVELS[k].name }));

const valueOf = (m: EquipmentModel, f: FieldDef): string => {
  if (f.key === "lamps") return lampsToLines(m.lamps);
  if (f.key === "total") return m.total === undefined ? "" : String(m.total);
  if (f.key === "lampNote") return m.lampNote ?? "";
  return String((m as unknown as Record<string, unknown>)[f.key] ?? "");
};

/** Every editable field of one bed model, with History per field and Remove. */
export function ModelEditor({ id, m, meta }: { id: string; m: EquipmentModel; meta: RowMeta }) {
  return (
    <details data-hub-addition="" data-testid={`model-${id}-section`} style={{ marginTop: 10 }}>
      <summary>
        <b>Edit this model</b>
      </summary>
      <RowEditor
        def={ROW_KINDS.model}
        id={id}
        meta={meta}
        initialOf={(f) => valueOf(m, f)}
        shownOf={(f) => {
          if (f.key === "lamps") return m.lamps.length ? m.lamps.map((l) => `${l[0]} ×${l[1]}`).join(" · ") : "—";
          if (f.key === "level") return LEVELS[m.level]?.name ?? m.level;
          const v = valueOf(m, f);
          return v === "" ? "—" : v;
        }}
        options={{ level: levelOptions }}
      />
    </details>
  );
}

/** Add a bed model, and bring back removed ones. */
export function ModelTools({ count }: { count: number }) {
  const def = ROW_KINDS.model;
  return (
    <div className="card" data-hub-addition="" data-testid="model-tools" style={{ marginBottom: 18 }}>
      <h3>Add or bring back bed models</h3>
      <div className="note" style={{ marginTop: 0 }}>
        A model cannot be removed while any bed uses it. Its key (used in the data) never changes, and a removed model&apos;s key is never given to another model.
      </div>
      <AddRow def={def} code="" required={["name", "short", "maker", "level"]} options={{ level: levelOptions }} />
      <RemovedRows def={def} code="*" count={count} />
    </div>
  );
}
