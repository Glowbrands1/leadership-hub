"use client";

import { Fragment, useState } from "react";
import { Button, ChipSelect, Field, Modal, PageHeader, cardClass, cx, inputClass } from "@/components/ui";
import { useOrgRoles } from "@/lib/hub-state";
import { newId } from "@/lib/store";
import { REGIONS, type OrgRole, type RegionCode, type RegionFilter } from "@/lib/types";
import { REGION_OPTIONS } from "@/lib/options";

const LEVELS = [1, 2, 3, 4, 5] as const;
const LEVEL_NAMES: Record<OrgRole["level"], string> = {
  1: "CEO / Visionary",
  2: "Executive team and regional directors",
  3: "Managers and district managers",
  4: "Salon directors, GMs and technicians",
  5: "Other seats",
};

export function visibleRoles(roles: OrgRole[], region: RegionFilter): OrgRole[] {
  return roles.filter((r) => region === "ALL" || r.region === null || r.region === region);
}

export function OrgChartView() {
  const [roles, setRoles] = useOrgRoles();
  const [region, setRegion] = useState<RegionFilter>("ALL");
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<OrgRole | null>(null);

  const shown = visibleRoles(roles, region);

  return (
    <>
      <PageHeader eyebrow="ORG CHART" title="Accountability chart">
        <ChipSelect label="Region" value={region} options={REGION_OPTIONS} onChange={setRegion} />
        <Button variant="primary" onClick={() => setAdding(true)}>
          Add role
        </Button>
      </PageHeader>

      <section aria-label="Org chart" className={cx(cardClass, "overflow-x-auto px-5 py-8")}>
        <div className="flex min-w-[900px] flex-col items-stretch">
          {LEVELS.map((level, i) => {
            const seats = shown.filter((r) => r.level === level);
            if (seats.length === 0) return null;
            return (
              <Fragment key={level}>
                {i > 0 && <div className="mx-auto h-7 w-0.5 self-center bg-line" aria-hidden />}
                <div role="group" aria-label={LEVEL_NAMES[level]} className="flex flex-wrap justify-center gap-4">
                  {seats.map((role) => (
                    <SeatBox key={role.id} role={role} onClick={() => setSelected(role)} />
                  ))}
                </div>
              </Fragment>
            );
          })}
        </div>
      </section>

      <section aria-label="Legend" className="flex flex-wrap gap-2 text-xs font-medium text-muted">
        <span className="glass-tile rounded-full px-3 py-1">Solid box: filled seat</span>
        <span className="glass-tile rounded-full px-3 py-1">Dashed box: seat shown for structure or open</span>
      </section>

      <RoleModal
        key={selected?.id ?? (adding ? "new" : "closed")}
        open={adding || selected !== null}
        role={selected}
        onClose={() => {
          setAdding(false);
          setSelected(null);
        }}
        onSave={(role) => {
          setRoles((prev) => (prev.some((r) => r.id === role.id) ? prev.map((r) => (r.id === role.id ? role : r)) : [...prev, role]));
          setAdding(false);
          setSelected(null);
        }}
        onRemove={(role) => {
          setRoles((prev) => prev.filter((r) => r.id !== role.id));
          setSelected(null);
        }}
      />
    </>
  );
}

function SeatBox({ role, onClick }: { role: OrgRole; onClick: () => void }) {
  const top = role.level === 1;
  const dashed = role.structural || role.name === null;
  return (
    <button
      type="button"
      onClick={onClick}
      data-dashed={dashed}
      className={cx(
        "glass-tile glass-hover box-border min-w-[150px] px-4 py-3 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze",
        top && "bg-ink/90 text-white ring-ink/40",
        dashed && "border border-dashed border-muted/50",
      )}
    >
      <b className="block text-sm">{role.name ?? "[Open role]"}</b>
      <span className={cx("text-xs", top ? "text-gold-head" : "text-muted")}>{role.title}</span>
    </button>
  );
}

function RoleModal({
  open,
  role,
  onClose,
  onSave,
  onRemove,
}: {
  open: boolean;
  role: OrgRole | null;
  onClose: () => void;
  onSave: (role: OrgRole) => void;
  onRemove: (role: OrgRole) => void;
}) {
  const [name, setName] = useState(role?.name ?? "");
  const [title, setTitle] = useState(role?.title ?? "");
  const [level, setLevel] = useState<OrgRole["level"]>(role?.level ?? 4);
  const [region, setRegion] = useState<RegionCode | "">(role?.region ?? "");
  const [responsibilities, setResponsibilities] = useState((role?.responsibilities ?? []).join("\n"));

  const isTop = role?.level === 1;

  return (
    <Modal
      open={open}
      title={role ? "Edit seat" : "Add role"}
      onClose={onClose}
      footer={
        <>
          {role && !isTop && (
            <Button className="mr-auto text-[#8a1c1c]" onClick={() => onRemove(role)}>
              Remove seat
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!title.trim()}
            onClick={() =>
              onSave({
                id: role?.id ?? newId("o"),
                name: name.trim() || null,
                title: title.trim(),
                level,
                region: region || null,
                structural: role?.structural,
                responsibilities: responsibilities.split("\n").map((r) => r.trim()).filter(Boolean),
              })
            }
          >
            {role ? "Save seat" : "Add role"}
          </Button>
        </>
      }
    >
      <Field label="Seat title">
        <input
          name="seat-title"
          autoComplete="off"
          className={inputClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Salon Director · Topeka…"
        />
      </Field>
      <Field label="Person (leave blank for an open seat)">
        <input name="person" autoComplete="off" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="[Open role]" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Reports at level">
          <select
            className={inputClass}
            value={level}
            disabled={isTop}
            onChange={(e) => setLevel(Number(e.target.value) as OrgRole["level"])}
          >
            {LEVELS.filter((l) => isTop || l > 1).map((l) => (
              <option key={l} value={l}>
                {l} · {LEVEL_NAMES[l]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Region">
          <select className={inputClass} value={region} onChange={(e) => setRegion(e.target.value as RegionCode | "")}>
            <option value="">All regions</option>
            {REGIONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Responsibilities (one per line)">
        <textarea className={cx(inputClass, "min-h-24 py-2")} value={responsibilities} onChange={(e) => setResponsibilities(e.target.value)} />
      </Field>
    </Modal>
  );
}
