"use client";

import { Field, inputClass } from "@/components/ui";
import { linkCovers, type BrainRole, type Company } from "@/lib/brain/autofill";

export const ROLE_OPTIONS: { value: BrainRole; label: string }[] = [
  { value: "leadership", label: "Leadership" },
  { value: "manager", label: "Manager" },
  { value: "staff", label: "Staff" },
];
export const ROLE_LABEL = Object.fromEntries(ROLE_OPTIONS.map((o) => [o.value, o.label])) as Record<BrainRole, string>;
export type CompanyChoice = Company | "";
export const COMPANY_LABEL: Record<Company, string> = { stc: "Sun Tan City", bcs: "Buff City Soap", both: "Both companies" };
/** `empty` words the blank choice, offered only while nothing is chosen. A Staff link cannot be for both. */
export const companyOptions = (value: CompanyChoice, empty: string, role?: BrainRole): { value: CompanyChoice; label: string }[] => [
  ...(value ? [] : [{ value: "" as const, label: empty }]),
  ...(["stc", "bcs", "both"] as const).filter((c) => !role || linkCovers(role, c)).map((c) => ({ value: c, label: COMPANY_LABEL[c] })),
];

export const SHOWN_ONCE = "Shown once. Paste into Claude: Settings > Connectors > Add custom connector, no authentication.";
export type Copy = (text: string, what: string) => Promise<void>;

export function LinkField({ label, url }: { label: string; url: string }) {
  return (
    <Field label={label}>
      <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} font-mono`} />
    </Field>
  );
}
