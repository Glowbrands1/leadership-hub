"use client";

import { Field, inputClass } from "@/components/ui";
import { departmentLabel, linkCovers, storesOf, type Access, type BrainRole, type Catalog, type Company } from "@/lib/brain/autofill";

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

/** The departments in words: "All shared", then any private folders, rather than the whole list. */
export function readable(a: Access, { departments, private: folders }: Catalog) {
  const shared = departments.filter((d) => !folders.includes(d));
  const all = shared.length > 0 && shared.every((d) => a.departments.includes(d));
  return [...(all ? ["All shared"] : []), ...a.departments.filter((d) => !all || !shared.includes(d)).map(departmentLabel)].join(", ");
}

/** The stores in words; one the Hub does not know by its code. */
export const storeNames = (a: Pick<Access, "company" | "stores">) =>
  a.stores.length === 0 ? "All stores" : a.stores.map((code) => storesOf(a.company).find((s) => s.code === code)?.name ?? code).join(", ");

export const SHOWN_ONCE = "Shown once. Paste into Claude: Settings > Connectors > Add custom connector, no authentication.";
export type Copy = (text: string, what: string) => Promise<void>;

export function LinkField({ label, url }: { label: string; url: string }) {
  return (
    <Field label={label}>
      <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} font-mono`} />
    </Field>
  );
}
