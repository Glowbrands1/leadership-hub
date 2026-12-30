"use client";

import { Fragment, useState } from "react";
import { Button, ChipSelect, Modal } from "@/components/ui";
import { accessProblem, departmentLabel, linkCovers, mayBeConfidential, offeredDepartments, storesOf, suggested, takesStores, type Access, type BrainRole, type Catalog, type Company } from "@/lib/brain/autofill";
import type { BrainPerson } from "@/lib/brain/people";
import { companyOptions, LinkField, ROLE_OPTIONS, SHOWN_ONCE, type CompanyChoice, type Copy } from "./shared";

type Result = { ok: true; url?: string } | { ok: false; message: string };

function Check({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-9 items-center gap-2 text-sm has-disabled:text-muted">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-bronze" />
      {label}
    </label>
  );
}

const legend = "mb-1 p-0 text-[13px] font-semibold text-muted";

/** A checkbox in a column, named by its row and column. */
function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-9 items-center justify-center">
      <input type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-bronze" />
    </label>
  );
}

/** Creates a link with the suggested access, or changes what a working one allows. */
export function AccessDialog({ person, catalog, save, copy, onClose }: { person: BrainPerson; catalog: Catalog; save: (access: Access) => Promise<Result>; copy: Copy; onClose: () => void }) {
  const editing = !!person.liveKeyId;
  const { fill } = person;
  const departments = offeredDepartments(person.name, catalog, person.current);
  const [access, setAccess] = useState<Access>(() => {
    const from = person.current ? { ...person.current, company: person.current.company ?? fill.company } : fill;
    return { role: from.role, company: from.company, departments: from.departments.filter((d) => departments.includes(d)), writes: from.writes.filter((d) => departments.includes(d)), stores: from.stores, hub: from.hub, confidential: from.confidential };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const leadership = access.role === "leadership";
  const confidentialAllowed = mayBeConfidential(access.role, fill.kind);
  // What will be sent: a setting that no longer applies is off, not hidden and still on.
  const chosen: Access = {
    ...access,
    company: access.company && linkCovers(access.role, access.company) ? access.company : null,
    hub: leadership || (access.hub && !!fill.hubMemberName),
    confidential: access.confidential && confidentialAllowed,
  };
  const problem = accessProblem(chosen, fill, departments);
  const pickStores = takesStores(access.role, fill.kind);
  const stores = storesOf(chosen.company);
  // One the link already has but the Hub does not know stays in sight, to be unticked.
  const listed = [...stores, ...access.stores.filter((code) => !stores.some((s) => s.code === code)).map((code) => ({ code, name: code }))];

  /** A new level or brand brings its own suggested departments and stores. Stores already picked stay while the brand does. */
  const change = (role: BrainRole, company: Company | null) =>
    setAccess((a) => {
      const next = suggested({ name: person.name, kind: fill.kind, assigned: fill.assigned }, role, company, catalog);
      const keep = a.company === company && a.stores.length > 0 && takesStores(role, fill.kind);
      return { ...a, role, company, ...next, stores: keep ? a.stores : next.stores };
    });
  const toggle = (order: string[], ticked: string[], one: string, on: boolean) => order.filter((x) => (x === one ? on : ticked.includes(x)));

  async function submit() {
    setBusy(true);
    setError(null);
    const res = await save(chosen);
    setBusy(false);
    if (!res.ok) setError(res.message);
    else if (res.url) setUrl(res.url);
    else onClose();
  }

  if (url) {
    return (
      <Modal
        open
        title={`${person.name}'s link`}
        onClose={onClose}
        footer={
          <>
            <Button onClick={onClose}>Done</Button>
            <Button variant="primary" onClick={() => copy(url, `${person.name}'s link`).then(() => setCopied(true))}>{copied ? "Copy again" : "Copy link"}</Button>
          </>
        }
      >
        <LinkField label="Personal link" url={url} />
        <p className="m-0 text-sm">{SHOWN_ONCE}</p>
      </Modal>
    );
  }

  return (
    <Modal
      open
      title={editing ? `Edit ${person.name}'s access` : `Create a link for ${person.name}`}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || !!problem} onClick={submit}>{busy ? "Saving…" : editing ? "Save access" : "Create link"}</Button>
        </>
      }
    >
      {editing && <p className="m-0 text-sm text-muted">Their link stays the same.</p>}
      <div className="flex flex-wrap gap-3">
        <ChipSelect label="Access level" value={access.role} options={ROLE_OPTIONS} onChange={(role) => change(role, access.company)} />
        <ChipSelect<CompanyChoice>
          label="Brand"
          value={chosen.company ?? ""}
          options={companyOptions(chosen.company ?? "", "Choose a brand", access.role)}
          onChange={(company) => company && change(access.role, company)}
        />
      </div>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className={legend}>Stores</legend>
        {!pickStores ? (
          <p className="m-0 text-sm text-muted">Every store. Only store and support staff can be limited.</p>
        ) : !chosen.company ? (
          <p className="m-0 text-sm text-muted">Choose a brand first.</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              {listed.map((s) => (
                <Check key={s.code} label={s.name} checked={access.stores.includes(s.code)} onChange={(on) => setAccess((a) => ({ ...a, stores: toggle(listed.map((l) => l.code), a.stores, s.code, on) }))} />
              ))}
            </div>
            {access.stores.length === 0 && fill.kind !== "store" && <p className="m-0 text-xs text-muted">None ticked: they see every store.</p>}
          </>
        )}
      </fieldset>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className={legend}>Departments</legend>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 text-sm">
          <span aria-hidden />
          <span aria-hidden className="text-xs text-muted">Can read</span>
          <span aria-hidden className="text-xs text-muted">Can add notes</span>
          {departments.map((d) => (
            <Fragment key={d}>
              <span aria-hidden>{departmentLabel(d)}</span>
              {/* Someone who can add notes to a department can read it. */}
              <Tick
                label={`${departmentLabel(d)}: can read`}
                checked={access.departments.includes(d)}
                onChange={(on) => setAccess((a) => ({ ...a, departments: toggle(departments, a.departments, d, on), writes: on ? a.writes : toggle(departments, a.writes, d, false) }))}
              />
              <Tick
                label={`${departmentLabel(d)}: can add notes`}
                checked={access.writes.includes(d)}
                onChange={(on) => setAccess((a) => ({ ...a, writes: toggle(departments, a.writes, d, on), departments: on ? toggle(departments, a.departments, d, true) : a.departments }))}
              />
            </Fragment>
          ))}
        </div>
        <p className="m-0 mt-1 text-xs text-muted">Everyone can also read and add to their own notes.</p>
      </fieldset>
      <div>
        {leadership ? (
          <p className="m-0 text-sm text-muted">Leadership reads every L10 room.</p>
        ) : (
          <>
            <Check label="L10 rooms" checked={chosen.hub} disabled={!fill.hubMemberName} onChange={(hub) => setAccess((a) => ({ ...a, hub }))} />
            <p className="m-0 text-xs text-muted">{fill.hubMemberName ? `Their own, as “${fill.hubMemberName}”: ${person.rooms.join(", ")}.` : "They are not on any L10 room's member list."}</p>
          </>
        )}
        {confidentialAllowed && (
          <>
            <Check label="Confidential" checked={chosen.confidential} onChange={(confidential) => setAccess((a) => ({ ...a, confidential }))} />
            <p className="m-0 text-xs text-muted">Confidential: HR forms, hiring, reviews with names, chats, training submissions and access lists.</p>
          </>
        )}
      </div>
      {(error || problem) && <p role={error ? "alert" : undefined} className="m-0 text-sm font-semibold">{error ?? problem}</p>}
    </Modal>
  );
}
