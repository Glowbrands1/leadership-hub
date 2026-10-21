"use client";

import { useState } from "react";
import { Badge, Button, ChipSelect, Field, KpiCard, Modal, PageHeader, cardClass, cx, inputClass, tableHeadClass } from "@/components/ui";
import { AS_OF } from "@/lib/clock";
import { LOCATIONS, getLocation } from "@/lib/data/locations";
import { addMonths, formatCurrency, formatDate, formatLongDate } from "@/lib/format";
import { useLeases } from "@/lib/hub-state";
import { REGION_OPTIONS } from "@/lib/options";
import { isExpiringWithin12Months, isNoticeDueWithin90Days, leaseStatus } from "@/lib/status";
import { newId } from "@/lib/store";
import type { Lease, LeaseDocument, RegionFilter } from "@/lib/types";

const ROW = "grid grid-cols-[1.6fr_1.2fr_1fr_1fr_1fr_1fr_1fr] items-center gap-3 px-[18px] py-3.5 text-sm";

export function leaseSummary(leases: Lease[], asOf = AS_OF) {
  const active = leases.filter((l) => l.start <= asOf && l.expires >= asOf);
  return {
    active: active.length,
    expiring: leases.filter((l) => isExpiringWithin12Months(l, asOf)).length,
    noticesDue: leases.filter((l) => isNoticeDueWithin90Days(l, asOf)).length,
    monthlyRent: active.reduce((sum, l) => sum + l.monthlyRent, 0),
  };
}

export function LeasesView() {
  const [leases, setLeases] = useLeases();
  const [region, setRegion] = useState<RegionFilter>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [doc, setDoc] = useState<LeaseDocument | null>(null);

  const filtered = leases.filter((l) => region === "ALL" || getLocation(l.locationId)?.region === region);
  const selected = filtered.find((l) => l.id === selectedId) ?? filtered[0];
  const summary = leaseSummary(filtered);
  const selectedName = selected ? (getLocation(selected.locationId)?.name ?? selected.locationId) : "";

  return (
    <>
      <PageHeader eyebrow="LEASES" title="Lease portfolio">
        <ChipSelect label="Region" value={region} options={REGION_OPTIONS} onChange={setRegion} />
        <Button variant="primary" onClick={() => setAdding(true)}>
          Add lease
        </Button>
      </PageHeader>

      <section aria-label="Summary" className="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-3">
        <KpiCard label="Active leases" value={String(summary.active)} testId="lease-active" />
        <KpiCard label="Expiring in 12 months" value={String(summary.expiring)} testId="lease-expiring" />
        <KpiCard label="Notices due in 90 days" value={String(summary.noticesDue)} testId="lease-notices" />
        <KpiCard label="Total monthly rent" value={formatCurrency(summary.monthlyRent)} testId="lease-rent" />
      </section>

      <section aria-label="Lease table" className={cx(cardClass, "overflow-x-auto")}>
        <div className="min-w-[860px]" role="table" aria-label="Leases">
          <div role="row" className={cx(ROW, tableHeadClass, "rounded-t-[9px]")}>
            {["LOCATION", "LANDLORD", "START", "EXPIRES", "MONTHLY RENT", "NOTICE DUE", "STATUS"].map((h) => (
              <span key={h} role="columnheader">
                {h}
              </span>
            ))}
          </div>
          {filtered.map((lease) => {
            const isSelected = lease.id === selected?.id;
            return (
              <div
                key={lease.id}
                role="row"
                tabIndex={0}
                aria-selected={isSelected}
                onClick={() => setSelectedId(lease.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedId(lease.id);
                  }
                }}
                className={cx(
                  ROW,
                  "cursor-pointer border-t border-rule transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-bronze",
                  isSelected ? "bg-sunny" : "hover:bg-cream/60",
                )}
              >
                <span role="cell" className="font-semibold">
                  {getLocation(lease.locationId)?.name ?? lease.locationId}
                </span>
                <span role="cell">{lease.landlord}</span>
                <span role="cell" className="font-mono">
                  {formatDate(lease.start)}
                </span>
                <span role="cell" className="font-mono">
                  {formatDate(lease.expires)}
                </span>
                <span role="cell" className="font-mono">
                  {formatCurrency(lease.monthlyRent)}
                </span>
                <span role="cell" className="font-mono">
                  {formatDate(lease.noticeDue)}
                </span>
                <span role="cell">
                  <Badge>{leaseStatus(lease)}</Badge>
                </span>
              </div>
            );
          })}
          {filtered.length === 0 && <p className="m-0 border-t border-rule px-[18px] py-4 text-sm text-muted">No leases in this region.</p>}
        </div>
      </section>

      {selected && (
        <section aria-label="Selected lease" className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4">
          <div className={cx(cardClass, "flex flex-col gap-1.5 p-5")}>
            <h2 className="m-0 mb-1.5 text-base font-bold">Key terms · {selectedName}</h2>
            {[
              ["Renewal options", selected.renewalOptions],
              ["Escalations", selected.escalations],
              ["CAM / NNN", selected.camNnn],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-t border-rule py-[9px] text-sm">
                <span className="text-muted">{k}</span>
                <span className="text-right">{v}</span>
              </div>
            ))}
          </div>
          <div className={cx(cardClass, "flex flex-col gap-1.5 p-5")}>
            <h2 className="m-0 mb-1.5 text-base font-bold">Documents</h2>
            {selected.documents.map((d) => (
              <button
                key={d.name}
                type="button"
                onClick={() => setDoc(d)}
                className="flex min-h-11 items-center border-t border-rule text-left text-sm font-semibold text-bronze hover:underline"
              >
                {d.name}.pdf
              </button>
            ))}
            {selected.documents.length === 0 && <p className="m-0 border-t border-rule py-3 text-sm text-muted">No documents uploaded yet.</p>}
          </div>
        </section>
      )}

      <Modal open={doc !== null} title={doc ? `${doc.name}.pdf` : ""} onClose={() => setDoc(null)} footer={<Button onClick={() => setDoc(null)}>Close</Button>}>
        {doc && (
          <>
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted">Lease</dt>
              <dd className="m-0">{selectedName}</dd>
              <dt className="text-muted">Pages</dt>
              <dd className="m-0 font-mono">{doc.pages}</dd>
              <dt className="text-muted">Uploaded</dt>
              <dd className="m-0">{formatLongDate(doc.uploaded)}</dd>
            </dl>
            <p className="m-0 rounded-lg bg-cream px-3 py-2.5 text-[13px] text-muted">
              Preview uses mock data. Document files will open here once lease storage is connected.
            </p>
          </>
        )}
      </Modal>

      <AddLeaseModal
        key={String(adding)}
        open={adding}
        onClose={() => setAdding(false)}
        onAdd={(lease) => {
          setLeases((prev) => [...prev, lease]);
          setSelectedId(lease.id);
          setAdding(false);
        }}
      />
    </>
  );
}

function AddLeaseModal({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (lease: Lease) => void }) {
  const [form, setForm] = useState({
    locationId: LOCATIONS[0].id,
    landlord: "",
    start: AS_OF,
    expires: addMonths(AS_OF, 120),
    noticeDue: addMonths(AS_OF, 114),
    monthlyRent: "",
    renewalOptions: "",
    escalations: "",
    camNnn: "",
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const rent = Number(form.monthlyRent.replace(/[$,]/g, ""));
  const valid = form.landlord.trim() && rent > 0 && form.start < form.expires && form.noticeDue <= form.expires;

  return (
    <Modal
      open={open}
      title="Add lease"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() =>
              onAdd({
                id: newId("l"),
                locationId: form.locationId,
                landlord: form.landlord.trim(),
                start: form.start,
                expires: form.expires,
                noticeDue: form.noticeDue,
                monthlyRent: rent,
                renewalOptions: form.renewalOptions.trim() || "—",
                escalations: form.escalations.trim() || "—",
                camNnn: form.camNnn.trim() || "—",
                documents: [],
              })
            }
          >
            Add lease
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Location">
          <select className={inputClass} value={form.locationId} onChange={set("locationId")}>
            {LOCATIONS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Landlord">
          <input className={inputClass} value={form.landlord} onChange={set("landlord")} />
        </Field>
        <Field label="Start">
          <input type="date" className={inputClass} value={form.start} onChange={set("start")} />
        </Field>
        <Field label="Expires">
          <input type="date" className={inputClass} value={form.expires} onChange={set("expires")} />
        </Field>
        <Field label="Notice due">
          <input type="date" className={inputClass} value={form.noticeDue} onChange={set("noticeDue")} />
        </Field>
        <Field label="Monthly rent">
          <input inputMode="decimal" className={cx(inputClass, "font-mono")} value={form.monthlyRent} onChange={set("monthlyRent")} placeholder="$0" />
        </Field>
      </div>
      <Field label="Renewal options">
        <input className={inputClass} value={form.renewalOptions} onChange={set("renewalOptions")} placeholder="e.g. Two 5-year options" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Escalations">
          <input className={inputClass} value={form.escalations} onChange={set("escalations")} placeholder="e.g. 3% annually" />
        </Field>
        <Field label="CAM / NNN">
          <input className={inputClass} value={form.camNnn} onChange={set("camNnn")} placeholder="e.g. NNN · $2.10/sf" />
        </Field>
      </div>
    </Modal>
  );
}
