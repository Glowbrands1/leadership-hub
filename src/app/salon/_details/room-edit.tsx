"use client";

import { LEVELS } from "@/lib/salon/calc";
import { ROW_KINDS, roomProblem, validateRoomChanges, type FieldDef } from "@/lib/salon/edit";
import type { Room, RowMeta, Salon } from "@/lib/salon/types";
import { AddRow, RemovedRows, RowEditor } from "./row-edit";
import { useSalon } from "./SalonDetailsApp";

const levelOptions = (["l4", "vpro", "l3", "l2", "l1", "spa", "empty", "util"] as const).map((k) => ({ value: k, label: `${LEVELS[k].name}${LEVELS[k].tag ? ` · ${LEVELS[k].tag}` : ""}` }));

const valueOf = (r: Room, f: FieldDef): string | boolean => {
  switch (f.key) {
    case "roomId":
      return r.id ?? "";
    case "level":
      return r.level;
    case "label":
      return r.label ?? "";
    case "dims":
      return r.dims ?? "";
    case "mapLabel":
      return r.mapLabel ?? "";
    case "standUp":
      return r.standUp === true;
    case "inactive":
      return r.inactive === true;
    default:
      return String(r[f.key as "x" | "y" | "w" | "h"]);
  }
};

/** The selected room's number, level, label, dimensions, map label, flags and position, shown while Edit is on. */
export function RoomEditor({ r, rowId, meta }: { r: Room; rowId: string; meta: RowMeta }) {
  const { showRoom } = useSalon();
  const beds = r.equip?.length ?? 0;
  const validate = (changes: Record<string, unknown>) => {
    const base = validateRoomChanges(changes);
    if (base) return base;
    if (!("room_id" in changes) && !("level" in changes)) return null;
    const id = "room_id" in changes ? String(changes.room_id).trim() : (r.id ?? "");
    const level = "level" in changes ? String(changes.level).trim() : r.level;
    return roomProblem(id || null, level, beds);
  };
  return (
    <details open data-hub-addition="" data-testid={`room-${rowId}-section`} style={{ marginTop: 14 }}>
      <summary>
        <b>Edit this room</b>
      </summary>
      <RowEditor
        key={rowId}
        def={ROW_KINDS.room}
        id={rowId}
        meta={meta}
        initialOf={(f) => valueOf(r, f)}
        shownOf={(f) => {
          const v = valueOf(r, f);
          if (f.kind === "boolean") return v ? "Yes" : "No";
          if (f.key === "level") return LEVELS[r.level]?.name ?? r.level;
          return v === "" ? "—" : String(v);
        }}
        options={{ level: levelOptions }}
        validate={validate}
        onRemoved={() => showRoom("")}
      />
    </details>
  );
}

/** Add a room, and bring back removed ones (works for a salon with none). */
export function RoomTools({ s }: { s: Salon }) {
  const def = ROW_KINDS.room;
  return (
    <div className="card" data-hub-addition="" data-testid="room-tools" style={{ marginTop: 18 }}>
      <h3>Add or bring back rooms</h3>
      <div className="note" style={{ marginTop: 0 }}>
        A room must have no beds before it can be removed or set to Empty or Support; a bed room needs a room number.
      </div>
      <AddRow def={def} code={s.code} required={["level", "x", "y", "w", "h"]} options={{ level: levelOptions }} />
      <RemovedRows def={def} code={s.code} count={s.rooms.length} />
    </div>
  );
}
