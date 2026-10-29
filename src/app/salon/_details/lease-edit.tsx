"use client";

import { ROW_KINDS, type FieldDef } from "@/lib/salon/edit";
import type { Action, Billback, Lease, RowMeta, SalonDataset } from "@/lib/salon/types";
import { RowEditor } from "./row-edit";
import { Section } from "./safety-edit";

const text = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : Array.isArray(v) ? (v.length ? v.join(" · ") : "—") : String(v));

/** A lease field's current value by its edit-function name (flat names for the nested objects). */
function leaseValue(L: Lease, key: string): string | string[] {
  const nested: Record<string, [keyof Lease, string]> = {
    hvac_maintains: ["hvacLease", "maintains"], hvac_repairs: ["hvacLease", "repairs"], hvac_replaces: ["hvacLease", "replaces"], hvac_cost_paid_by: ["hvacLease", "costPaidBy"],
    hvac_cap: ["hvacLease", "cap"], hvac_frequency: ["hvacLease", "frequency"], hvac_governing: ["hvacLease", "governing"], hvac_gaps: ["hvacLease", "gaps"],
    cam_structure: ["cam", "structure"], cam_share: ["cam", "share"], cam_cap: ["cam", "cap"], cam_admin_fee: ["cam", "adminFee"], cam_roof_in_cam: ["cam", "roofInCam"],
    cam_exclusions: ["cam", "exclusions"], cam_audit: ["cam", "audit"], cam_objection: ["cam", "objection"], cam_risk: ["cam", "risk"],
    dir_landlord_of_record: ["directory", "landlordOfRecord"], dir_chain: ["directory", "chain"], dir_manager: ["directory", "manager"], dir_issues: ["directory", "issues"], dir_priority: ["directory", "priority"],
    svc_contract: ["service", "contract"], svc_cadence: ["service", "cadence"], svc_reporting: ["service", "reporting"], svc_risk: ["service", "risk"],
    quick_service: ["quick", "service"], quick_replacement: ["quick", "replacement"], quick_limit: ["quick", "limit"], quick_required: ["quick", "required"],
    quick_call_first: ["quick", "callFirst"], quick_ends: ["quick", "ends"],
  };
  const camel: Record<string, keyof Lease> = { landlord_full: "landlordFull", notice_deadline: "noticeDeadline", required_action: "requiredAction", term_note: "termNote", options_note: "optionsNote" };
  const n = nested[key];
  if (n) {
    const obj = L[n[0]] as unknown as Record<string, string | string[]> | undefined;
    return obj?.[n[1]] ?? (key === "hvac_gaps" ? [] : "");
  }
  return (L[camel[key] ?? (key as keyof Lease)] as string | undefined) ?? "";
}

/** One salon's lease facts (all of its sections), shown on the Lease tab while Edit is on. */
export function LeaseEditor({ code, lease, meta }: { code: string; lease: Lease; meta: RowMeta }) {
  return (
    <details open data-hub-addition="" data-testid={`lease-${code}-section`} style={{ marginBottom: 18 }}>
      <summary>
        <b>Edit this lease</b>
      </summary>
      <RowEditor
        def={ROW_KINDS.lease}
        id={code}
        meta={meta}
        initialOf={(f: FieldDef) => {
          const v = leaseValue(lease, f.key);
          return Array.isArray(v) ? v.join("\n") : v;
        }}
        shownOf={(f: FieldDef) => text(leaseValue(lease, f.key))}
      />
    </details>
  );
}

/** The lease's document list (file names only for now): add, rename, remove, restore. */
export function LeaseDocsEditor({ code, docs, data }: { code: string; docs: string[]; data: SalonDataset }) {
  return (
    <div className="card" data-hub-addition="" data-testid="lease-docs-editor" style={{ marginBottom: 18 }}>
      <h3>Edit document list</h3>
      <div className="note" style={{ marginTop: 0 }}>
        File names only. The files themselves are not uploaded to the Hub yet.
      </div>
      <Section<string>
        def={ROW_KINDS.leaseDoc}
        code={code}
        rows={docs}
        ids={data.ids?.lease_documents?.[code]}
        metaOf={(id) => data.meta?.lease_documents?.[id]}
        summary={(d) => d}
        value={(d) => d}
        required={["file_name"]}
      />
    </div>
  );
}

/** Every action and billback (portfolio-wide), on the portfolio Leases tab while Edit is on. */
export function ActionsBillbacksEditor({ data }: { data: SalonDataset }) {
  return (
    <div className="card" data-hub-addition="" data-testid="actions-editor" style={{ marginTop: 18 }}>
      <h3>Edit actions and billbacks</h3>
      <Section<Action>
        def={ROW_KINDS.action}
        code=""
        rows={data.ACTIONS}
        ids={data.ids?.lease_actions as unknown as string[] | undefined}
        metaOf={(id) => data.meta?.lease_actions?.[id]}
        summary={(a) => `#${a.n} · ${a.action}`}
        value={(a, f) => (f.key === "codes" ? a.codes.join("\n") : a[f.key as keyof Action])}
        required={["action"]}
      />
      <Section<Billback>
        def={ROW_KINDS.billback}
        code=""
        rows={data.BILLBACKS}
        ids={data.ids?.billbacks as unknown as string[] | undefined}
        metaOf={(id) => data.meta?.billbacks?.[id]}
        summary={(b) => `${b.code} · ${b.what}`}
        value={(b, f) => b[f.key as keyof Billback]}
        required={["code", "store", "what", "low", "high"]}
      />
    </div>
  );
}
