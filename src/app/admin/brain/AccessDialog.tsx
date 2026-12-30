"use client";

import { useState } from "react";
import { Button, ChipSelect, Modal } from "@/components/ui";
import { accessProblem, departmentLabel, linkCovers, mayBeConfidential, suggestedDepartments, type Access, type BrainRole, type Catalog, type Company } from "@/lib/brain/autofill";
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

/** Creates a link with the suggested access, or changes what a working one allows. */
export function AccessDialog({ person, catalog, save, copy, onClose }: { person: BrainPerson; catalog: Catalog; save: (access: Access) => Promise<Result>; copy: Copy; onClose: () => void }) {
  const { departments } = catalog;
  const editing = !!person.liveKeyId;
  const { fill } = person;
  const [access, setAccess] = useState<Access>(() => {
    const from = person.current ? { ...person.current, company: person.current.company ?? fill.company } : fill;
    return { role: from.role, company: from.company, departments: from.departments.filter((d) => departments.includes(d)), hub: from.hub, confidential: from.confidential };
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

  /** A new level or brand brings its own suggested departments. */
  const change = (role: BrainRole, company: Company | null) =>
    setAccess((a) => ({ ...a, role, company, departments: suggestedDepartments({ name: person.name, kind: fill.kind }, role, company, catalog) }));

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
      <fieldset className="m-0 grid min-w-0 grid-cols-1 gap-x-4 border-0 p-0 sm:grid-cols-2">
        <legend className="mb-1 p-0 text-[13px] font-semibold text-muted">Departments they can read</legend>
        {departments.map((d) => (
          <Check
            key={d}
            label={departmentLabel(d)}
            checked={access.departments.includes(d)}
            onChange={(on) => setAccess((a) => ({ ...a, departments: departments.filter((x) => (x === d ? on : a.departments.includes(x))) }))}
          />
        ))}
      </fieldset>
      <div>
        {leadership ? (
          <p className="m-0 text-sm text-muted">Leadership reads every L10 room.</p>
        ) : (
          <>
            <Check label="Read their own L10 rooms" checked={chosen.hub} disabled={!fill.hubMemberName} onChange={(hub) => setAccess((a) => ({ ...a, hub }))} />
            <p className="m-0 text-xs text-muted">{fill.hubMemberName ? `As “${fill.hubMemberName}”: ${person.rooms.join(", ")}.` : "They are not on any L10 room's member list."}</p>
          </>
        )}
        {confidentialAllowed && <Check label="Confidential notes" checked={chosen.confidential} onChange={(confidential) => setAccess((a) => ({ ...a, confidential }))} />}
      </div>
      {(error || problem) && <p role={error ? "alert" : undefined} className="m-0 text-sm font-semibold">{error ?? problem}</p>}
    </Modal>
  );
}
