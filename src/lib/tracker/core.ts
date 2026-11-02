import type { BrandCard, Vto } from "@/lib/meetings/types";
import { text } from "./v2";

/**
 * The Quarterly Tracker export's business-plan part (plan.core) mapped onto the Leadership meeting's Business Plan:
 * vision → Vision, mission → Mission (purpose), niche → Niche, values → Core Values, marketing → Marketing by Brand,
 * revised → Plan revised. Only the parts present in the file are changed; everything else in the plan stays.
 */
export function coreToVto(core: unknown, newId: () => string): { patch: Partial<Vto>; summary: string[] } {
  const o = core && typeof core === "object" && !Array.isArray(core) ? (core as Record<string, unknown>) : {};
  const patch: Partial<Vto> = {};
  const summary: string[] = [];
  const str = (k: string) => text(o[k], 4000).trim();
  if (str("vision")) {
    patch.vision = str("vision");
    summary.push("Vision");
  }
  if (str("mission")) {
    patch.purpose = str("mission");
    summary.push("Mission (purpose)");
  }
  if (str("niche")) {
    patch.niche = str("niche");
    summary.push("Niche");
  }
  if (str("revised")) {
    patch.revised = str("revised");
    summary.push("Plan revised date");
  }
  if (Array.isArray(o.values)) {
    const values = o.values.flatMap((v) => {
      const x = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
      const name = text(x.name, 200).trim();
      const desc = text(x.desc, 2000).trim();
      return name || desc ? [{ id: newId(), name, desc }] : [];
    });
    if (values.length) {
      patch.coreValues = values;
      summary.push(`${values.length} core values`);
    }
  }
  if (Array.isArray(o.marketing)) {
    const brands: BrandCard[] = o.marketing.flatMap((m) => {
      const x = m && typeof m === "object" ? (m as Record<string, unknown>) : {};
      const brand = text(x.brand, 200).trim();
      if (!brand) return [];
      const diffs = Array.isArray(x.differentiators) ? x.differentiators.map((d) => text(d, 500).trim()) : [];
      return [{ id: newId(), brand, target: text(x.target, 2000).trim(), differentiators: diffs, process: text(x.process, 2000).trim(), guarantee: text(x.guarantee, 2000).trim() }];
    });
    if (brands.length) {
      patch.brands = brands;
      summary.push(`${brands.length} brand ${brands.length === 1 ? "card" : "cards"} (marketing by brand)`);
    }
  }
  return { patch, summary };
}
