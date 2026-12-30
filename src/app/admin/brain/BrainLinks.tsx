"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Badge, Button, Card, ChipSelect, EmptyState, Modal, tableClass, tableHeadClass } from "@/components/ui";
import { departmentLabel, needsBrand, needsStore, suggested, type Access, type BrainRole, type Catalog, type Company } from "@/lib/brain/autofill";
import { isListed, isMissingLink, isReady, shownAccess, type BrainPerson } from "@/lib/brain/people";
import { AccessDialog } from "./AccessDialog";
import { createBrainLinkAction, revokeBrainLinkAction, setBrainCompanyAction, updateBrainLinkPermissionsAction } from "./actions";
import { BuiltInKeys, type BuiltInKey } from "./BuiltInKeys";
import { COMPANY_LABEL, companyOptions, LinkField, ROLE_LABEL, ROLE_OPTIONS, readable, SHOWN_ONCE, storeNames, type Copy } from "./shared";

type Dialog = { kind: "access"; person: BrainPerson } | { kind: "revoke"; person: BrainPerson } | { kind: "bulk" } | null;
type BulkOutcome = { name: string; url?: string; error?: string };
const unreachable = { ok: false as const, message: "The Hub did not answer. Refresh the page before trying again." };

/** On the plain pinned column a glass button has no visible edge, so these have a real one. */
const ROW_BUTTON = "min-h-9 w-full rounded-lg border-bronze/45 bg-white text-bronze-deep shadow-none ring-0 hover:border-bronze hover:bg-sunny";
const ROW_REVOKE = "min-h-9 w-full rounded-lg border-line bg-transparent text-muted shadow-none ring-0 hover:border-ink/40 hover:bg-white hover:text-ink";

/** The person with another brand, and the departments and stores suggested for it. */
const withCompany = (p: BrainPerson, company: Company, catalog: Catalog): BrainPerson => ({
  ...p,
  fill: { ...p.fill, company, ...suggested({ name: p.name, kind: p.fill.kind, assigned: p.fill.assigned }, p.fill.role, company, catalog) },
});

export function BrainLinks({ initial, connected, catalog, builtIn, notice, madeElsewhere }: { initial: BrainPerson[]; connected: boolean; /** What the brain has to offer; no departments while it cannot say, and then no access can be given. */ catalog: Catalog; builtIn: BuiltInKey[]; notice: string | null; madeElsewhere: string[] }) {
  const { departments } = catalog;
  const [people, setPeople] = useState(initial);
  // Full links exist only here, until the page is left: neither the Hub's database nor a later visit has them.
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  /** Whose companies are being saved. One save at a time each, so an older one cannot undo a newer choice. */
  const [saving, setSaving] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [department, setDepartment] = useState("");
  const [brand, setBrand] = useState<Company | "none" | "">("");
  const [level, setLevel] = useState<BrainRole | "">("");
  const missing = people.filter(isMissingLink);
  const canGive = connected && departments.length > 0;

  const homes = useMemo(() => {
    const order = [...departments, "Other"];
    return [...new Set(people.map((p) => p.fill.home))].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  }, [people, departments]);
  const shown = people.filter((p) => {
    const a = shownAccess(p);
    return isListed(p) && (!department || p.fill.home === department) && (!brand || (a.company ?? "none") === brand) && (!level || a.role === level);
  });

  const patch = (id: string, change: Partial<BrainPerson>) => setPeople((all) => all.map((p) => (p.id === id ? { ...p, ...change } : p)));

  async function create(person: BrainPerson, access: Access) {
    const res = await createBrainLinkAction(person.createId!, access).catch(() => unreachable);
    if (res.ok) {
      patch(person.id, { status: "active", liveKeyId: res.keyId, current: res.access });
      setUrls((all) => ({ ...all, [person.id]: res.url }));
    }
    return res;
  }

  async function edit(person: BrainPerson, access: Access) {
    const res = await updateBrainLinkPermissionsAction(person.liveKeyId!, access).catch(() => unreachable);
    if (!res.ok) return res;
    patch(person.id, { current: res.access });
    setMessage("Saved. The change is live in Claude and ChatGPT.");
    return { ok: true as const };
  }

  async function setCompany(person: BrainPerson, company: Company) {
    setError(null);
    setMessage("");
    patch(person.id, withCompany(person, company, catalog));
    setSaving((all) => [...all, person.id]);
    const res = await setBrainCompanyAction(person.userId!, company).catch(() => unreachable);
    setSaving((all) => all.filter((id) => id !== person.id));
    if (!res.ok) {
      patch(person.id, { fill: person.fill });
      return setError(`${person.name}: ${res.message}`);
    }
    setMessage(`${person.name} is set to ${COMPANY_LABEL[company]}.`);
  }

  async function revoke(person: BrainPerson) {
    setBusy(true);
    setError(null);
    const res = await revokeBrainLinkAction(person.liveKeyId!).catch(() => unreachable);
    setBusy(false);
    if (!res.ok) return setError(res.message);
    patch(person.id, { status: "revoked", liveKeyId: null, current: null });
    setUrls((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== person.id)));
    setDialog(null);
    setMessage(`${person.name}'s link is revoked.`);
  }

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(`${what} copied.`);
    } catch {
      setMessage("Copying is blocked in this browser. Select the link and copy it.");
    }
  }

  const open = (next: Dialog) => {
    setError(null);
    setMessage("");
    setDialog(next);
  };
  const close = () => !busy && setDialog(null);

  return (
    <>
      {notice && <EmptyState>{notice}</EmptyState>}
      {madeElsewhere.length > 0 && (
        <EmptyState>
          {madeElsewhere.length} working {madeElsewhere.length === 1 ? "key was" : "keys were"} not made on this page: {madeElsewhere.join(", ")}. Check these before giving the same person a second link; revoke them in Company Brain.
        </EmptyState>
      )}
      <Card className="flex flex-col gap-4 p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
          <p className="m-0 max-w-[60ch] text-sm text-muted">Each link is personal and shown in full only once, right after it is created. If someone loses theirs, revoke it and create a new one.</p>
          <Button variant="primary" disabled={!canGive || missing.length === 0 || saving.length > 0} onClick={() => open({ kind: "bulk" })}>
            Create links for everyone missing one{missing.length ? ` (${missing.length})` : ""}
          </Button>
        </div>
        <div className="flex flex-wrap gap-3 px-5">
          <ChipSelect label="Filter by department" value={department} options={[{ value: "", label: "All departments" }, ...homes.map((h) => ({ value: h, label: departmentLabel(h) }))]} onChange={setDepartment} />
          <ChipSelect
            label="Filter by brand"
            value={brand}
            options={[{ value: "", label: "All brands" }, ...(["stc", "bcs", "both"] as const).map((c) => ({ value: c, label: COMPANY_LABEL[c] })), { value: "none", label: "Not set" }]}
            onChange={setBrand}
          />
          <ChipSelect label="Filter by access level" value={level} options={[{ value: "", label: "All access levels" }, ...ROLE_OPTIONS]} onChange={setLevel} />
        </div>
        <p role="status" className="m-0 px-5 text-sm font-semibold text-bronze-deep empty:hidden">{message}</p>
        {error && !dialog && <p role="alert" className="m-0 px-5 text-sm font-semibold">{error}</p>}
        <div className="overflow-x-auto rounded-b-[inherit]">
          <table className={tableClass}>
            <thead className={tableHeadClass}>
              <tr>
                {["Name", "Hub role", "Brand", "L10 rooms", "Access level", "Departments it can read", "Hub data", "Confidential", "Brain link"].map((h) => <th key={h} scope="col">{h}</th>)}
                <th scope="col" className="sticky right-0 bg-ink">Actions</th>
              </tr>
            </thead>
            {homes.map((home) => {
              const group = shown.filter((p) => p.fill.home === home);
              if (group.length === 0) return null;
              return (
                <tbody key={home}>
                  <tr>
                    <th scope="rowgroup" colSpan={10} className="bg-sunny/60 text-xs tracking-wide text-bronze-deep uppercase">{departmentLabel(home)} ({group.length})</th>
                  </tr>
                  {group.map((p) => (
                    <Row key={p.id} p={p} catalog={catalog} saving={saving.includes(p.id)} setCompany={setCompany}>
                      {!p.liveKeyId && !p.disabled && (
                        <Button variant="outline" className={ROW_BUTTON} disabled={!canGive || busy || saving.includes(p.id)} aria-label={`Create link for ${p.name}`} onClick={() => open({ kind: "access", person: p })}>
                          Create link
                        </Button>
                      )}
                      {urls[p.id] && (
                        <Button variant="outline" className={ROW_BUTTON} aria-label={`Copy link for ${p.name}`} onClick={() => copy(urls[p.id], `${p.name}'s link`)}>
                          Copy link
                        </Button>
                      )}
                      {p.liveKeyId && !p.disabled && (
                        <Button variant="outline" className={ROW_BUTTON} disabled={!canGive || !p.current || busy} aria-label={`Edit access for ${p.name}`} onClick={() => open({ kind: "access", person: p })}>
                          Edit access
                        </Button>
                      )}
                      {p.liveKeyId && (
                        // Someone already off the Hub: one click. A working link in use asks first.
                        <Button variant={p.disabled ? "primary" : "outline"} className={p.disabled ? "min-h-9 w-full rounded-lg" : ROW_REVOKE} disabled={!connected || busy} aria-label={`Revoke link for ${p.name}`} onClick={() => (p.disabled ? revoke(p) : open({ kind: "revoke", person: p }))}>
                          Revoke
                        </Button>
                      )}
                    </Row>
                  ))}
                </tbody>
              );
            })}
          </table>
          {shown.length === 0 && <p className="m-0 px-5 py-4 text-sm text-muted">Nobody matches these filters.</p>}
        </div>
      </Card>

      {builtIn.length > 0 && <BuiltInKeys keys={builtIn} catalog={catalog} />}

      {dialog?.kind === "access" && (
        <AccessDialog person={dialog.person} catalog={catalog} save={(access) => (dialog.person.liveKeyId ? edit(dialog.person, access) : create(dialog.person, access))} copy={copy} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "bulk" && <BulkDialog people={missing} create={create} copy={copy} onClose={() => setDialog(null)} />}
      <Modal
        open={dialog?.kind === "revoke"}
        title={dialog?.kind === "revoke" ? `Revoke ${dialog.person.name}'s link?` : ""}
        onClose={close}
        footer={
          <>
            <Button disabled={busy} onClick={close}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={() => dialog?.kind === "revoke" && revoke(dialog.person)}>{busy ? "Revoking…" : "Revoke link"}</Button>
          </>
        }
      >
        <p className="m-0 text-sm">Their Company Brain connector stops working straight away. You can create a new link later.</p>
        {error && <p role="alert" className="m-0 text-sm font-semibold">{error}</p>}
      </Modal>
    </>
  );
}

function Row({ p, catalog, saving, setCompany, children }: { p: BrainPerson; catalog: Catalog; saving: boolean; setCompany: (p: BrainPerson, company: Company) => void; children: ReactNode }) {
  const a = shownAccess(p);
  const isSuggestion = !p.current && !p.disabled;
  const company = a.company;
  const missingBrand = !p.liveKeyId && !p.disabled && needsBrand(p.fill);
  // To the brain, no store means every store.
  const missingStore = !p.disabled && (!!p.current || !p.liveKeyId) && needsStore(a, p.fill.kind);
  const read = readable(a, catalog);
  // Someone who left has no suggestion worth showing, only the link they still have.
  const known = !!p.current || !p.disabled;
  return (
    <tr>
      <th scope="row">{p.name}</th>
      <td className="min-w-36">
        {p.title ?? p.access}
        {p.title && <span className="block text-xs text-muted">{p.access}</span>}
      </td>
      <td>
        {p.userId && !p.disabled && !p.current ? (
          <fieldset disabled={saving} className="contents">
            <ChipSelect label={`Brand for ${p.name}`} size="sm" value={company ?? ""} options={companyOptions(company ?? "", "Not set")} onChange={(v) => v && setCompany(p, v)} />
          </fieldset>
        ) : company ? (
          COMPANY_LABEL[company]
        ) : (
          <span className="text-muted">{p.current ? "None" : "Not set"}</span>
        )}
        {missingBrand && <Badge tone="warn" className="mt-1.5">Needs brand</Badge>}
        {company && !missingStore && known && <span className="mt-1 block text-xs text-muted">{storeNames(a)}</span>}
        {company && missingStore && <Badge tone="warn" className="mt-1.5">{p.current ? "Sees all stores" : "Needs store"}</Badge>}
      </td>
      <td className="min-w-40">{p.rooms.join(", ") || <span className="text-muted">None</span>}</td>
      <td>
        {known ? ROLE_LABEL[a.role] : "–"}
        {isSuggestion && <span className="block text-xs text-muted">Suggested</span>}
      </td>
      <td className="min-w-52 text-xs">{(known && read) || "–"}</td>
      <td className="whitespace-nowrap">{!known ? "–" : a.role === "leadership" ? "All rooms" : a.hub ? "Own rooms" : "None"}</td>
      <td>{!known ? "–" : a.confidential ? "Yes" : "No"}</td>
      <td>
        {p.disabled ? (
          <>
            <Badge tone="bad">Should revoke</Badge>
            <span className="mt-1 block max-w-48 text-xs">Hub access removed. The link still works until you press Revoke.</span>
          </>
        ) : (
          <Badge tone={p.status === "active" ? "ok" : p.status === "none" ? "warn" : "bad"}>{p.status === "active" ? "Active" : p.status === "none" ? "None" : "Revoked"}</Badge>
        )}
      </td>
      {/* Pinned, so the buttons stay in sight while the wide table scrolls under them. */}
      <td className="sticky right-0 border-l border-l-line/60 bg-[#fbf7ef]">
        <div className="flex w-28 flex-col gap-1.5">{children}</div>
      </td>
    </tr>
  );
}

function BulkDialog({ people, create, copy, onClose }: { people: BrainPerson[]; create: (p: BrainPerson, a: Access) => Promise<Awaited<ReturnType<typeof createBrainLinkAction>>>; copy: Copy; onClose: () => void }) {
  // The list as it was when the dialog opened: `people` shrinks as links are made.
  const [ready] = useState(() => people.filter(isReady));
  const [skipped] = useState(() => people.filter((p) => !isReady(p)));
  const [phase, setPhase] = useState<"confirm" | "running" | "done">("confirm");
  const [outcomes, setOutcomes] = useState<BulkOutcome[]>([]);
  const made = outcomes.filter((o) => o.url);
  const failed = outcomes.filter((o) => o.error);

  async function run() {
    setPhase("running");
    // One at a time, so every link that was made is shown even if a later one fails.
    for (const p of ready) {
      const { role, company, departments, writes, stores, hub, confidential } = p.fill;
      const res = await create(p, { role, company, departments, writes, stores, hub, confidential });
      setOutcomes((all) => [...all, res.ok ? { name: p.name, url: res.url } : { name: p.name, error: res.message }]);
    }
    setPhase("done");
  }

  return (
    <Modal
      open
      title={phase === "done" ? `${made.length} ${made.length === 1 ? "link" : "links"} created` : "Create links for everyone missing one?"}
      onClose={() => phase !== "running" && onClose()}
      footer={
        phase === "done" ? (
          <>
            <Button onClick={onClose}>Done</Button>
            {made.length > 0 && <Button variant="primary" onClick={() => copy(made.map((o) => `${o.name}\t${o.url}`).join("\n"), "All links")}>Copy all</Button>}
          </>
        ) : (
          <>
            <Button disabled={phase === "running"} onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={phase === "running" || ready.length === 0} onClick={run}>
              {phase === "running" ? `Creating ${Math.min(outcomes.length + 1, ready.length)} of ${ready.length}…` : `Create ${ready.length} ${ready.length === 1 ? "link" : "links"}`}
            </Button>
          </>
        )
      }
    >
      {phase === "done" ? (
        <>
          {made.length > 0 && <p className="m-0 text-sm">{SHOWN_ONCE} Send each person only their own.</p>}
          {failed.length > 0 && (
            <ul role="alert" className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {failed.map((o) => <li key={o.name}><strong>{o.name}:</strong> {o.error}</li>)}
            </ul>
          )}
          <div className="flex max-h-[45vh] flex-col gap-3 overflow-y-auto p-1">{made.map((o) => <LinkField key={o.url} label={o.name} url={o.url!} />)}</div>
        </>
      ) : (
        <>
          <p className="m-0 text-sm">Each person gets a working link with the access suggested for them:</p>
          <div className="flex max-h-[45vh] flex-col gap-3 overflow-y-auto p-1 text-sm">
            {ROLE_OPTIONS.map(({ value, label }) => {
              const group = ready.filter((p) => p.fill.role === value);
              return group.length === 0 ? null : (
                <section key={value} aria-label={label}>
                  <h3 className="m-0 mb-1 text-sm font-semibold">{label} ({group.length})</h3>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {group.map((p) => (
                      <li key={p.id}>
                        {p.name} <span className="text-muted">{COMPANY_LABEL[p.fill.company!]} · {storeNames(p.fill)}{p.fill.confidential ? " · confidential" : ""}{p.fill.hub ? "" : " · no L10 rooms"}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
          {skipped.length > 0 && <p className="m-0 text-sm"><strong>Skipped, needs a brand, a store or both Ops departments ({skipped.length}):</strong> {skipped.map((p) => p.name).join(", ")}</p>}
        </>
      )}
    </Modal>
  );
}
