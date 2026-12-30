"use client";

import { useState } from "react";
import { Badge, Button, Card, ChipSelect, EmptyState, Field, inputClass, Modal, tableClass, tableHeadClass } from "@/components/ui";
import type { BrainRole, OpsBrand } from "@/lib/brain/autofill";
import { isMissingLink, type BrainPerson } from "@/lib/brain/people";
import { createBrainLinkAction, revokeBrainLinkAction } from "./actions";

const ROLE_OPTIONS: { value: BrainRole; label: string }[] = [
  { value: "leadership", label: "Leadership" },
  { value: "manager", label: "Manager" },
  { value: "staff", label: "Staff" },
];
type BrandChoice = OpsBrand | "";
const BRAND_LABEL: Record<OpsBrand, string> = { stc: "Sun Tan City", bcs: "Buff City Soap" };
const BRAND_OPTIONS: { value: BrandChoice; label: string }[] = [
  { value: "", label: "Choose a brand" },
  { value: "stc", label: BRAND_LABEL.stc },
  { value: "bcs", label: BRAND_LABEL.bcs },
];

type Dialog = { kind: "create"; person: BrainPerson } | { kind: "revoke"; person: BrainPerson } | { kind: "bulk" } | null;
type BulkOutcome = { name: string; url?: string; error?: string };
const unreachable = { ok: false as const, message: "The Hub did not answer. Refresh the page before trying again." };

export function BrainLinks({ initial, connected, notice, madeElsewhere }: { initial: BrainPerson[]; connected: boolean; notice: string | null; madeElsewhere: string[] }) {
  const [people, setPeople] = useState(initial);
  // Full links exist only here, until the page is left: neither the Hub's database nor a later visit has them.
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const missing = people.filter(isMissingLink);

  const patch = (id: string, change: Partial<BrainPerson>) => setPeople((all) => all.map((p) => (p.id === id ? { ...p, ...change } : p)));

  async function create(person: BrainPerson, role: BrainRole, brand: OpsBrand) {
    const res = await createBrainLinkAction(person.userId!, role, brand).catch(() => unreachable);
    if (res.ok) {
      patch(person.id, { status: "active", liveKeyId: res.keyId });
      setUrls((all) => ({ ...all, [person.id]: res.url }));
    }
    return res;
  }

  async function revoke(person: BrainPerson) {
    setBusy(true);
    setError(null);
    const res = await revokeBrainLinkAction(person.liveKeyId!).catch(() => unreachable);
    setBusy(false);
    if (!res.ok) return setError(res.message);
    patch(person.id, { status: "revoked", liveKeyId: null });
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
          <Button variant="primary" disabled={!connected || missing.length === 0} onClick={() => open({ kind: "bulk" })}>
            Create links for everyone missing one{missing.length ? ` (${missing.length})` : ""}
          </Button>
        </div>
        <p role="status" className="m-0 px-5 text-sm font-semibold text-bronze-deep empty:hidden">{message}</p>
        {error && !dialog && <p role="alert" className="m-0 px-5 text-sm font-semibold">{error}</p>}
        <div className="overflow-x-auto rounded-b-[inherit]">
          <table className={tableClass}>
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Hub role</th>
                <th scope="col">Brand</th>
                <th scope="col">L10 rooms</th>
                <th scope="col">Brain link</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <th scope="row">{p.name}</th>
                  <td>
                    {p.title ?? p.access}
                    {p.title && <span className="block text-xs text-muted">{p.access}</span>}
                  </td>
                  <td>{p.fill.opsBrand ? BRAND_LABEL[p.fill.opsBrand] : <span className="text-muted">Not set</span>}</td>
                  <td className="min-w-48">{p.rooms.join(", ") || <span className="text-muted">None</span>}</td>
                  <td>
                    <Badge tone={p.status === "active" ? "ok" : p.status === "none" ? "warn" : "bad"}>{p.status === "active" ? "Active" : p.status === "none" ? "None" : "Revoked"}</Badge>
                    {p.disabled && p.liveKeyId && <span className="mt-1 block max-w-48 text-xs">Hub access removed. The link still works until you press Revoke.</span>}
                  </td>
                  <td>
                    <div className="flex justify-end gap-2">
                      {!p.liveKeyId && !p.disabled && (
                        <Button variant="outline" disabled={!connected || busy} aria-label={`Create link for ${p.name}`} onClick={() => open({ kind: "create", person: p })}>
                          Create link
                        </Button>
                      )}
                      {p.liveKeyId && !p.disabled && (
                        <Button
                          variant="outline"
                          disabled={!urls[p.id]}
                          title={urls[p.id] ? undefined : "Links are shown once. To get a new one, revoke this link and create another."}
                          aria-label={`Copy link for ${p.name}`}
                          onClick={() => copy(urls[p.id], `${p.name}'s link`)}
                        >
                          Copy link
                        </Button>
                      )}
                      {p.liveKeyId && (
                        // Someone already off the Hub: one click. A working link in use asks first.
                        <Button variant="outline" disabled={!connected || busy} aria-label={`Revoke link for ${p.name}`} onClick={() => (p.disabled ? revoke(p) : open({ kind: "revoke", person: p }))}>
                          Revoke
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {dialog?.kind === "create" && <CreateDialog person={dialog.person} create={create} copy={copy} onClose={() => setDialog(null)} />}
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

type Create = (person: BrainPerson, role: BrainRole, brand: OpsBrand) => ReturnType<typeof createBrainLinkAction>;
type Copy = (text: string, what: string) => Promise<void>;

function LinkField({ label, url }: { label: string; url: string }) {
  return (
    <Field label={label}>
      <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} font-mono`} />
    </Field>
  );
}

function CreateDialog({ person, create, copy, onClose }: { person: BrainPerson; create: Create; copy: Copy; onClose: () => void }) {
  const [role, setRole] = useState<BrainRole>(person.fill.role);
  const [brand, setBrand] = useState<BrandChoice>(person.fill.opsBrand ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function submit() {
    if (!brand) return;
    setBusy(true);
    setError(null);
    const res = await create(person, role, brand);
    setBusy(false);
    if (res.ok) setUrl(res.url);
    else setError(res.message);
  }

  return (
    <Modal
      open
      title={url ? `${person.name}'s link` : `Create a link for ${person.name}`}
      onClose={() => !busy && onClose()}
      footer={
        url ? (
          <>
            <Button onClick={onClose}>Done</Button>
            <Button variant="primary" onClick={() => copy(url, `${person.name}'s link`).then(() => setCopied(true))}>{copied ? "Copy again" : "Copy link"}</Button>
          </>
        ) : (
          <>
            <Button disabled={busy} onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={busy || !brand} onClick={submit}>{busy ? "Creating…" : "Create link"}</Button>
          </>
        )
      }
    >
      {url ? (
        <>
          <p className="m-0 text-sm">Copy it now and send it to {person.name} privately. It will not be shown again after you leave this page.</p>
          <LinkField label="Personal link" url={url} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <ChipSelect label="Brain role" value={role} options={ROLE_OPTIONS} onChange={setRole} />
            <ChipSelect label="Brand" value={brand} options={BRAND_OPTIONS} onChange={setBrand} />
          </div>
          <p className="m-0 text-sm text-muted">
            {person.fill.hubAccess ? `Can read their L10 rooms, as “${person.fill.hubMemberName}”: ${person.rooms.join(", ")}.` : "No L10 access: they are not on any L10 room's member list."}
          </p>
          {error && <p role="alert" className="m-0 text-sm font-semibold">{error}</p>}
        </>
      )}
    </Modal>
  );
}

function BulkDialog({ people, create, copy, onClose }: { people: BrainPerson[]; create: Create; copy: Copy; onClose: () => void }) {
  // The list as it was when the dialog opened: `people` shrinks as links are made.
  const [list] = useState(people);
  const [brands, setBrands] = useState<Record<string, BrandChoice>>(() => Object.fromEntries(people.map((p) => [p.id, p.fill.opsBrand ?? ""])));
  const [phase, setPhase] = useState<"confirm" | "running" | "done">("confirm");
  const [outcomes, setOutcomes] = useState<BulkOutcome[]>([]);
  const ready = list.filter((p) => brands[p.id]);
  const skipped = list.length - ready.length;
  const made = outcomes.filter((o) => o.url);
  const failed = outcomes.filter((o) => o.error);

  async function run() {
    setPhase("running");
    // One at a time, so every link that was made is shown even if a later one fails.
    for (const p of ready) {
      const res = await create(p, p.fill.role, brands[p.id] as OpsBrand);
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
          {made.length > 0 && <p className="m-0 text-sm">Copy them now: they will not be shown again after you leave this page. Send each person only their own.</p>}
          {failed.length > 0 && (
            <ul role="alert" className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {failed.map((o) => <li key={o.name}><strong>{o.name}:</strong> {o.error}</li>)}
            </ul>
          )}
          <div className="flex max-h-[45vh] flex-col gap-3 overflow-y-auto p-1">{made.map((o) => <LinkField key={o.url} label={o.name} url={o.url!} />)}</div>
        </>
      ) : (
        <>
          <p className="m-0 text-sm">
            Each person gets a working personal link.{skipped > 0 && ` ${skipped} ${skipped === 1 ? "person has" : "people have"} no single brand in the Hub and will be skipped unless you choose one.`}
          </p>
          <ul className="m-0 flex max-h-[45vh] list-none flex-col gap-2 overflow-y-auto p-1">
            {list.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  <strong>{p.name}</strong> <span className="text-muted">{ROLE_OPTIONS.find((r) => r.value === p.fill.role)!.label}{p.fill.hubAccess ? "" : " · no L10 access"}</span>
                </span>
                {p.fill.opsBrand ? (
                  <span className="text-muted">{BRAND_LABEL[p.fill.opsBrand]}</span>
                ) : phase === "running" ? (
                  <span className="text-muted">{brands[p.id] ? BRAND_LABEL[brands[p.id] as OpsBrand] : "Skipped"}</span>
                ) : (
                  <ChipSelect label={`Brand for ${p.name}`} size="sm" value={brands[p.id]} options={BRAND_OPTIONS} onChange={(v) => setBrands((all) => ({ ...all, [p.id]: v }))} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
