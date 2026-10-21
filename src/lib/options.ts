import { REGIONS, type RegionFilter } from "./types";

export const REGION_OPTIONS: { value: RegionFilter; label: string }[] = [
  { value: "ALL", label: "All regions" },
  ...REGIONS.map((r) => ({ value: r.code as RegionFilter, label: r.name })),
];
