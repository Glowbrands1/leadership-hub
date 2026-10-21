"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Badge, Button, Card, CardTitle, Field, Modal, PageHeader, cx, inputClass, tableHeadClass } from "@/components/ui";
import { AS_OF } from "@/lib/clock";
import { LOCATIONS, getLocation } from "@/lib/data/locations";
import { formatDate, formatLongDate } from "@/lib/format";
import { useHvacUnits } from "@/lib/hub-state";
import { hvacNextDue, hvacStatus } from "@/lib/status";
import { newId, usePersistentState } from "@/lib/store";
import type { HvacUnit, Location, SalonDocument } from "@/lib/types";
import { FloorplanLegend, SampleFloorplan } from "./Floorplan";

export const SALON_TABS = [
  { id: "floorplan", label: "Floorplan" },
  { id: "hvac", label: "HVAC" },
  { id: "team", label: "Team" },
  { id: "documents", label: "Documents" },
] as const;
type TabId = (typeof SALON_TABS)[number]["id"];

const kvRow = "flex justify-between gap-4 border-t border-rule py-2.5 text-sm";

export function SalonView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const location = getLocation(params.get("location")) ?? LOCATIONS[0];
  const tabParam = params.get("tab");
  const tab: TabId = SALON_TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : "floorplan";

  function navigate(next: { location?: string; tab?: TabId }) {
    const sp = new URLSearchParams(params.toString());
    if (next.location) sp.set("location", next.location);
    if (next.tab) sp.set("tab", next.tab);
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  }

  const [allHvac, setAllHvac] = useHvacUnits();
  const units = allHvac[location.id] ?? location.hvac;
  const [addingRecord, setAddingRecord] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader eyebrow="SALON DETAILS" title={location.name}>
        <label className="flex items-center gap-2.5 text-sm font-semibold">
          Salon
          <select
            value={location.id}
            onChange={(e) => navigate({ location: e.target.value })}
            className="min-h-11 min-w-[220px] rounded-lg border border-field bg-white px-3 font-sans text-sm font-normal focus-visible:outline-2 focus-visible:outline-bronze"
          >
            {LOCATIONS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      </PageHeader>

      <nav aria-label="Salon sections" role="tablist" className="flex flex-wrap border-b border-line">
        {SALON_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => navigate({ tab: t.id })}
            className={cx(
              "-mb-px inline-flex min-h-11 items-center border-b-[3px] px-4 text-sm font-semibold transition-colors hover:text-bronze",
              tab === t.id ? "border-bronze text-bronze" : "border-transparent",
            )}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div className="flex flex-wrap items-start gap-4">
        <div role="tabpanel" className="flex min-w-0 flex-[999_1_460px] flex-col">
          {tab === "floorplan" && <FloorplanCard location={location} />}
          {tab === "hvac" && <HvacLog units={units} onAdd={() => setAddingRecord(true)} />}
          {tab === "team" && <TeamCard location={location} />}
          {tab === "documents" && <DocumentsCard location={location} />}
        </div>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          <Card aria-label="Facts" className="flex flex-col">
            <CardTitle className="mb-2">Salon facts</CardTitle>
            <div className={kvRow}>
              <span className="text-muted">Address</span>
              <span className="text-right">{location.address}</span>
            </div>
            <div className={kvRow}>
              <span className="text-muted">Square feet</span>
              <span className="font-mono">{location.squareFeet.toLocaleString("en-US")}</span>
            </div>
            <div className={kvRow}>
              <span className="text-muted">Tanning rooms</span>
              <span className="font-mono">{location.tanningRooms}</span>
            </div>
            <div className={kvRow}>
              <span className="text-muted">Spa suites</span>
              <span className="font-mono">{location.spaSuites}</span>
            </div>
            <div className={kvRow}>
              <span className="text-muted">Salon Director</span>
              <span>{location.director}</span>
            </div>
          </Card>
          <Card aria-label="HVAC" className="flex flex-col">
            <div className="mb-2 flex items-center justify-between">
              <CardTitle>HVAC units</CardTitle>
              <Button variant="link" onClick={() => setAddingRecord(true)}>
                Add record
              </Button>
            </div>
            {units.map((u) => (
              <div key={u.id} className={cx(kvRow, "items-center")}>
                <span className="font-semibold">
                  {u.label} <span className="font-normal text-muted">· {formatDate(u.lastService)}</span>
                </span>
                <Badge>{hvacStatus(u)}</Badge>
              </div>
            ))}
          </Card>
        </div>
      </div>

      <AddHvacRecordModal
        key={`${location.id}-${addingRecord}`}
        open={addingRecord}
        units={units}
        onClose={() => setAddingRecord(false)}
        onSave={(next) => {
          setAllHvac((prev) => ({ ...prev, [location.id]: next }));
          setAddingRecord(false);
        }}
      />
    </div>
  );
}

function FloorplanCard({ location }: { location: Location }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Record<string, { url: string; name: string; type: string }>>({});
  const upload = uploads[location.id];

  // Release object URLs when leaving the page.
  const uploadsRef = useRef(uploads);
  useEffect(() => {
    uploadsRef.current = uploads;
  }, [uploads]);
  useEffect(() => () => Object.values(uploadsRef.current).forEach((u) => URL.revokeObjectURL(u.url)), []);

  return (
    <Card aria-label="Floorplan" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="mb-1">Floorplan</CardTitle>
        <div className="flex gap-2">
          {upload && (
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => {
                URL.revokeObjectURL(upload.url);
                setUploads((prev) => {
                  const next = { ...prev };
                  delete next[location.id];
                  return next;
                });
              }}
            >
              Use sample plan
            </Button>
          )}
          <Button variant="outline" className="min-h-11 px-4" onClick={() => fileRef.current?.click()}>
            Upload plan
          </Button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          aria-label="Upload floorplan file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setUploads((prev) => ({ ...prev, [location.id]: { url: URL.createObjectURL(file), name: file.name, type: file.type } }));
            e.target.value = "";
          }}
        />
      </div>
      {upload ? (
        <figure className="m-0 flex flex-col gap-2">
          {upload.type === "application/pdf" ? (
            <iframe src={upload.url} title={upload.name} className="h-[420px] w-full rounded-lg border border-line" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
            <img src={upload.url} alt={`Uploaded floorplan for ${location.name}`} className="w-full rounded-lg bg-cream object-contain" />
          )}
          <figcaption className="text-[13px] text-muted">
            Previewing <span className="font-semibold">{upload.name}</span> · stays in this browser until storage is connected
          </figcaption>
        </figure>
      ) : (
        <>
          <SampleFloorplan locationName={location.name} />
          <FloorplanLegend />
        </>
      )}
    </Card>
  );
}

function HvacLog({ units, onAdd }: { units: HvacUnit[]; onAdd: () => void }) {
  return (
    <Card aria-label="HVAC service log" className="overflow-x-auto p-0">
      <div className="min-w-[520px]">
        <div className="flex items-center justify-between px-5 py-4">
          <CardTitle>HVAC service log</CardTitle>
          <Button variant="outline" onClick={onAdd}>
            Add record
          </Button>
        </div>
        <div className={cx("grid grid-cols-[1fr_1fr_1fr_1fr_2fr] gap-3 px-5 py-2.5", tableHeadClass)}>
          <span>UNIT</span>
          <span>LAST SERVICE</span>
          <span>NEXT DUE</span>
          <span>STATUS</span>
          <span>NOTES</span>
        </div>
        {units.map((u) => (
          <div key={u.id} className="grid grid-cols-[1fr_1fr_1fr_1fr_2fr] items-center gap-3 border-t border-rule px-5 py-3 text-sm">
            <span className="font-semibold">{u.label}</span>
            <span className="font-mono">{formatDate(u.lastService)}</span>
            <span className="font-mono">{formatDate(hvacNextDue(u))}</span>
            <Badge>{hvacStatus(u)}</Badge>
            <span className="text-muted">{u.notes ?? `Every ${u.intervalDays} days`}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function TeamCard({ location }: { location: Location }) {
  return (
    <Card aria-label="Team" className="flex flex-col">
      <CardTitle className="mb-2">Team</CardTitle>
      {location.team.map((m) => (
        <div key={m.name} className={kvRow}>
          <span className="font-semibold">
            {m.name} <span className="font-normal text-muted">· {m.role}</span>
          </span>
          <span className="font-mono text-muted">since {formatDate(m.since)}</span>
        </div>
      ))}
    </Card>
  );
}

function DocumentsCard({ location }: { location: Location }) {
  const [extra, setExtra] = usePersistentState<Record<string, SalonDocument[]>>("salon-documents", {});
  const fileRef = useRef<HTMLInputElement>(null);
  const docs = [...location.documents, ...(extra[location.id] ?? [])];
  return (
    <Card aria-label="Documents" className="flex flex-col">
      <div className="mb-2 flex items-center justify-between">
        <CardTitle>Documents</CardTitle>
        <Button variant="outline" onClick={() => fileRef.current?.click()}>
          Upload document
        </Button>
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          aria-label="Upload document file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const doc: SalonDocument = { name: file.name.replace(/\.[^.]+$/, ""), category: "Permit", updated: AS_OF };
            setExtra((prev) => ({ ...prev, [location.id]: [...(prev[location.id] ?? []), doc] }));
            e.target.value = "";
          }}
        />
      </div>
      {docs.map((d, i) => (
        <div key={`${d.name}-${i}`} className={cx(kvRow, "items-center")}>
          <span className="font-semibold text-bronze">{d.name}.pdf</span>
          <span className="text-[13px] text-muted">
            {d.category} · {formatLongDate(d.updated)}
          </span>
        </div>
      ))}
    </Card>
  );
}

function AddHvacRecordModal({
  open,
  units,
  onClose,
  onSave,
}: {
  open: boolean;
  units: HvacUnit[];
  onClose: () => void;
  onSave: (units: HvacUnit[]) => void;
}) {
  const NEW = "__new__";
  const [unitId, setUnitId] = useState(units[0]?.id ?? NEW);
  const [date, setDate] = useState(AS_OF);
  const [notes, setNotes] = useState("");

  function save() {
    if (unitId === NEW) {
      onSave([
        ...units,
        { id: newId("rtu"), label: `RTU ${units.length + 1}`, lastService: date, intervalDays: 180, notes: notes.trim() || undefined },
      ]);
    } else {
      onSave(
        units.map((u) =>
          u.id === unitId ? { ...u, lastService: date > u.lastService ? date : u.lastService, notes: notes.trim() || u.notes } : u,
        ),
      );
    }
  }

  return (
    <Modal
      open={open}
      title="Add HVAC service record"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!date} onClick={save}>
            Save record
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Unit">
          <select className={inputClass} value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
            <option value={NEW}>+ New unit (RTU {units.length + 1})</option>
          </select>
        </Field>
        <Field label="Service date">
          <input type="date" className={inputClass} value={date} max={AS_OF} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Notes (optional)">
        <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Filters replaced, belts checked…" />
      </Field>
    </Modal>
  );
}
