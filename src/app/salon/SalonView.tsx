"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Badge, Button, Card, CardTitle, EmptyState, Eyebrow, Field, Modal, PillTabs, cardClass, cx, inputClass, tableClass, tableHeadClass } from "@/components/ui";
import { AS_OF } from "@/lib/clock";
import { LOCATIONS, getLocation } from "@/lib/data/locations";
import { formatDate, formatLongDate } from "@/lib/format";
import { useHvacUnits } from "@/lib/hub-state";
import { hvacNextDue, hvacStatus } from "@/lib/status";
import { newId, usePersistentState } from "@/lib/store";
import { REGIONS, type HvacUnit, type Location, type SalonDocument } from "@/lib/types";
import { FloorplanLegend, SampleFloorplan } from "./Floorplan";

export const SALON_TABS = [
  { id: "floorplan", label: "Floorplan" },
  { id: "hvac", label: "HVAC" },
  { id: "team", label: "Team" },
  { id: "documents", label: "Documents" },
] as const;
type TabId = (typeof SALON_TABS)[number]["id"];

const kvRow = "flex justify-between gap-4 border-t border-line/50 py-2.5 text-sm";

/** Hero pill summarising the salon's HVAC units, e.g. "1 HVAC due soon". */
function hvacSummary(units: HvacUnit[]): { text: string; tone: "ok" | "warn" | "bad" } {
  const overdue = units.filter((u) => hvacStatus(u) === "Overdue").length;
  const dueSoon = units.filter((u) => hvacStatus(u) === "Due soon").length;
  if (overdue) return { text: `${overdue} HVAC overdue`, tone: "bad" };
  if (dueSoon) return { text: `${dueSoon} HVAC due soon`, tone: "warn" };
  return { text: "HVAC current", tone: "ok" };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function SalonView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const location = getLocation(params.get("location")) ?? LOCATIONS[0];
  const tabParam = params.get("tab");
  const urlTab: TabId = SALON_TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : "floorplan";
  // Show the chosen tab at once (arrow keys and clicks); the URL catches up in the same transition.
  const [tab, setOptimisticTab] = useOptimistic(urlTab);
  const [, startTabTransition] = useTransition();

  function navigate(next: { location?: string; tab?: TabId }) {
    const sp = new URLSearchParams(params.toString());
    if (next.location) sp.set("location", next.location);
    if (next.tab) sp.set("tab", next.tab);
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  }

  const [allHvac, setAllHvac] = useHvacUnits();
  const units = allHvac[location.id] ?? location.hvac;
  const [addingRecord, setAddingRecord] = useState(false);

  const hvac = hvacSummary(units);
  const regionName = REGIONS.find((r) => r.code === location.region)?.name ?? location.region;

  return (
    <div className="flex flex-col gap-5">
      <header className={cx(cardClass, "relative flex flex-col gap-5 overflow-hidden p-5 sm:p-6")}>
        <span aria-hidden className="absolute inset-x-10 top-0 h-0.5 bg-gradient-to-r from-transparent via-gold to-transparent" />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow>SALON DETAILS</Eyebrow>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="m-0 text-[22px] leading-tight sm:text-[28px] font-bold tracking-tight">{location.name}</h1>
              <Badge tone={hvac.tone}>{hvac.text}</Badge>
            </div>
            <p className="m-0 mt-1.5 text-sm text-muted">
              {location.address} · {regionName} · Director {location.director}
            </p>
          </div>
          <label className="flex items-center gap-2.5 text-sm font-semibold max-[480px]:w-full">
            Salon
            <select
              name="salon"
              value={location.id}
              onChange={(e) => navigate({ location: e.target.value })}
              className={cx(inputClass, "w-auto min-w-[200px] font-normal max-[480px]:flex-1")}
            >
              {LOCATIONS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ["Square feet", location.squareFeet.toLocaleString("en-US")],
            ["Tanning rooms", String(location.tanningRooms)],
            ["Spa suites", String(location.spaSuites)],
            ["Team", String(location.team.length)],
          ].map(([k, v]) => (
            <div key={k} className="glass-tile flex flex-col gap-1.5 px-4 py-3">
              <dt className="text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">{k}</dt>
              <dd className="m-0 font-mono text-[22px] leading-none font-medium tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </header>

      <PillTabs
        label="Salon sections"
        tabs={SALON_TABS}
        value={tab}
        idPrefix="salon"
        onChange={(id) =>
          startTabTransition(() => {
            setOptimisticTab(id);
            navigate({ tab: id });
          })
        }
      />

      <div className="flex flex-wrap items-start gap-4">
        <div
          role="tabpanel"
          id={`salon-panel-${tab}`}
          aria-labelledby={`salon-tab-${tab}`}
          className="flex min-w-0 flex-[999_1_460px] flex-col"
        >
          {tab === "floorplan" && <FloorplanCard location={location} />}
          {tab === "hvac" && <HvacLog units={units} onAdd={() => setAddingRecord(true)} />}
          {tab === "team" && <TeamCard location={location} />}
          {tab === "documents" && <DocumentsCard location={location} />}
        </div>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
          <Card aria-label="Facts" hover className="flex flex-col">
            <CardTitle className="mb-2">Salon facts</CardTitle>
            <dl className="m-0 divide-y divide-line/50 border-t border-line/50 text-sm">
              {[
                ["Address", location.address, false],
                ["Square feet", location.squareFeet.toLocaleString("en-US"), true],
                ["Tanning rooms", String(location.tanningRooms), true],
                ["Spa suites", String(location.spaSuites), true],
                ["Salon Director", location.director, false],
              ].map(([k, v, mono]) => (
                <div key={k as string} className="flex justify-between gap-4 py-2.5">
                  <dt className="text-muted">{k}</dt>
                  <dd className={cx("m-0 text-right", mono && "font-mono tabular-nums")}>{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card aria-label="HVAC" hover className="flex flex-col">
            <div className="mb-2 flex items-center justify-between">
              <CardTitle>HVAC units</CardTitle>
              <Button variant="link" onClick={() => setAddingRecord(true)}>
                Add record
              </Button>
            </div>
            {units.map((u) => (
              <div key={u.id} className={cx(kvRow, "items-center")}>
                <span className="font-semibold">
                  {u.label} <span className="font-mono font-normal text-muted tabular-nums">· {formatDate(u.lastService)}</span>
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
    <Card aria-label="Floorplan" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="mb-1">Floorplan</CardTitle>
        <div className="flex gap-2">
          {upload && (
            <Button
              variant="outline"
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
          <Button variant="outline" onClick={() => fileRef.current?.click()}>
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
            <iframe src={upload.url} title={upload.name} className="h-[420px] w-full rounded-2xl border border-line/60" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
            <img src={upload.url} alt={`Uploaded floorplan for ${location.name}`} className="w-full rounded-2xl bg-cream object-contain" />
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
    <Card aria-label="HVAC service log" className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
        <CardTitle>HVAC service log</CardTitle>
        <Button variant="primary" onClick={onAdd}>
          Add record
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className={cx(tableClass, "min-w-[560px]")} aria-label="HVAC units">
          <thead className={tableHeadClass}>
            <tr>
              <th scope="col">UNIT</th>
              <th scope="col">LAST SERVICE</th>
              <th scope="col">NEXT DUE</th>
              <th scope="col">STATUS</th>
              <th scope="col">NOTES</th>
            </tr>
          </thead>
          <tbody>
            {units.map((u) => (
              <tr key={u.id}>
                <th scope="row" className="whitespace-nowrap">
                  {u.label}
                </th>
                <td className="font-mono whitespace-nowrap tabular-nums">{formatDate(u.lastService)}</td>
                <td className="font-mono whitespace-nowrap tabular-nums">{formatDate(hvacNextDue(u))}</td>
                <td>
                  <Badge>{hvacStatus(u)}</Badge>
                </td>
                <td className="text-muted">{u.notes ?? `Every ${u.intervalDays} days`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {units.length === 0 && (
        <div className="p-5 pt-0">
          <EmptyState>No HVAC units recorded yet.</EmptyState>
        </div>
      )}
    </Card>
  );
}

function TeamCard({ location }: { location: Location }) {
  return (
    <Card aria-label="Team" className="flex flex-col">
      <CardTitle className="mb-3">Team</CardTitle>
      {location.team.length === 0 ? (
        <EmptyState>No team members listed yet.</EmptyState>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {location.team.map((m) => {
            const director = m.name === location.director;
            return (
              <li key={m.name} className="flex items-center gap-3 rounded-2xl px-1 py-2">
                <span
                  aria-hidden
                  className={cx(
                    "inline-flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ring-1",
                    director ? "bg-ink text-gold-head ring-ink" : "bg-sunny text-ink ring-line/70",
                  )}
                >
                  {initials(m.name)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-semibold">{m.name}</span>
                  <span className="text-[13px] text-muted">{m.role}</span>
                </span>
                <span className="shrink-0 font-mono text-xs text-muted tabular-nums">since {formatDate(m.since)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function DocumentsCard({ location }: { location: Location }) {
  const [extra, setExtra] = usePersistentState<Record<string, SalonDocument[]>>("salon-documents", {});
  const fileRef = useRef<HTMLInputElement>(null);
  const docs = [...location.documents, ...(extra[location.id] ?? [])];
  return (
    <Card aria-label="Documents" className="flex flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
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
      {docs.length === 0 ? (
        <EmptyState
          action={
            <Button variant="link" onClick={() => fileRef.current?.click()}>
              Upload
            </Button>
          }
        >
          No documents uploaded yet.
        </EmptyState>
      ) : (
        <ol className="relative m-0 ml-1.5 flex list-none flex-col gap-4 border-l-2 border-gold/40 py-1 pl-5">
          {docs.map((d, i) => (
            <li key={`${d.name}-${i}`} className="relative flex min-w-0 flex-col gap-0.5">
              <span aria-hidden className="absolute top-1.5 -left-[27px] size-3 rounded-full bg-gold ring-4 ring-white/70" />
              <span className="text-sm font-semibold break-words text-bronze-deep">{d.name}.pdf</span>
              <span className="text-[13px] text-muted">
                {d.category} · {formatLongDate(d.updated)}
              </span>
            </li>
          ))}
        </ol>
      )}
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
        <input
          name="hvac-notes"
          autoComplete="off"
          className={inputClass}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Filters replaced, belts checked…"
        />
      </Field>
    </Modal>
  );
}
