import type { EquipmentModel, Salon } from "./types";

/**
 * The Data Gaps rules, moved out of Marissa's Python build (build.py, "gaps") so the
 * page and the importer share one definition. The wording is hers, character for
 * character; a gap disappears as soon as the value behind it is fixed.
 *
 * Only rules that can be decided from the stored data live here. Four of her rules
 * need facts the dataset does not keep, and stay import-time findings (IMPORT_ONLY):
 * a map description that says "Empty" or names a level, the sheet's declared bed
 * counts, beds listed for rooms that are not drawn, and rooms in the dimension table
 * that are not on the map. The importer stores what it finds for those; they are not
 * recomputed here.
 */

export const STALE_YEAR = "2026";

/** Shapes of the gaps this module cannot recompute (see above). */
export const IMPORT_ONLY: RegExp[] = [
  /^Rm \S+ is marked Empty on the map but a .+ is still listed for it\.$/,
  /^Rm \S+ is colored\/labeled Level \d on the map, but the bed listed is a /,
  /^Rm \S+ has equipment listed \(.*\) but the room isn't drawn on the map\.$/,
  /^Dimension table lists rm .* but those rooms aren't on the map\.$/,
  /^Sheet says \d+ × .+ but \d+ rooms? (is|are) listed\.$/,
];

/**
 * The shapes of the gaps computeGaps produces (rule 1 also in the wording Marissa's build stored, which quoted
 * the map description the dataset does not keep). A stored gap with one of these shapes is replaced by the live
 * computation; it is never shown from the stored text.
 */
export const COMPUTED_SHAPES: RegExp[] = [
  /^Rm \S+ is on the map (as “.*” )?but has no equipment or serial listed\.$/,
  /^Rm \S+ is marked inactive/,
  /: no serial number on the sheet\.$/,
  /^No dimensions? /,
  /^Empty rooms: /,
  /^Square footage/,
  /^Emergency lights/,
  /^Sheet last updated /,
  /^HVAC \S+: make/,
  /^No HVAC units/,
];

/**
 * What a stored gap is now: recomputed from the data ("computed"), an import-time finding nobody can recompute
 * ("import"), or one of Marissa's hand-written notes ("note": free text that matches no rule shape).
 */
export function classifyStored(gap: string): "computed" | "import" | "note" {
  if (isImportOnly(gap)) return "import";
  return COMPUTED_SHAPES.some((re) => re.test(gap)) ? "computed" : "note";
}

const byNumber = (a: string, b: string) => Number(a) - Number(b);

export function computeGaps(
  salon: Salon,
  models: Record<string, Pick<EquipmentModel, "name">>,
  manualNotes: string[] = [],
  staleYear = STALE_YEAR,
): string[] {
  const gaps: string[] = [];
  const numbered = salon.rooms.filter((r) => r.id);
  const name = (key: string) => models[key]?.name ?? key;

  for (const r of numbered) {
    // On the map as a bed room, but no bed listed (the room record carries an empty equipment list).
    if (r.equip && r.equip.length === 0) {
      gaps.push(`Rm ${r.id} is on the map but has no equipment or serial listed.`);
    }
    if (r.inactive) gaps.push(`Rm ${r.id} is marked inactive on the map.`);
  }
  for (const r of numbered) {
    for (const e of r.equip ?? []) {
      if (!e.sn) gaps.push(`Rm ${r.id} ${name(e.model)}: no serial number on the sheet.`);
    }
  }

  if (numbered.some((r) => r.dims)) {
    const missing = numbered.filter((r) => !r.dims && r.level !== "util").map((r) => r.id as string);
    if (missing.length) gaps.push(`No dimensions on file for rm ${missing.sort(byNumber).join(", ")}.`);
  } else {
    gaps.push("No dimensions table on the sheet for any room.");
  }
  const empties = numbered.filter((r) => r.level === "empty").map((r) => r.id as string);
  if (empties.length) gaps.push(`Empty rooms: ${empties.sort(byNumber).join(", ")}.`);

  if (!salon.sqft) gaps.push("Square footage not on the sheet.");
  if (!salon.fixtures.some((f) => f.key === "E") && salon.legend.some((l) => l.includes("Emergency"))) {
    gaps.push("Emergency lights are in the legend but not placed on the map.");
  }
  if (salon.asOf && !salon.asOf.endsWith(staleYear)) gaps.push(`Sheet last updated ${salon.asOf}.`);
  gaps.push(...manualNotes);

  if (!salon.hvac.length) gaps.push("No HVAC units in the asset export for this salon.");
  for (const u of salon.hvac) {
    if (!u.retired && (!u.make || !u.sn)) gaps.push(`HVAC ${u.tag}: make, model and serial not recorded in the asset export.`);
  }
  return gaps;
}

/** True for a stored gap that computeGaps cannot reproduce on its own. */
export const isImportOnly = (gap: string) => IMPORT_ONLY.some((re) => re.test(gap));
