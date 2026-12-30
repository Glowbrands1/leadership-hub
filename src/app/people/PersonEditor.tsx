"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button, cx, Field, inputClass, Modal } from "@/components/ui";
import type { PeopleData } from "@/lib/people/data.server";
import {
  APP_IDS,
  APP_NAMES,
  HUB_ROLE_LABELS,
  hubAccessSummary,
  hubRoleLabel,
  isOff,
  opensWholeHub,
  rolesAfter,
  type AppAccount,
  type AppDirectory,
  type AppId,
  type AppSave,
  type AppScope,
  type MeetingAccess,
  type Person,
  type SaveInput,
  type SaveResult,
} from "@/lib/people/types";

const LINE_NAMES = { hub: "Leadership Hub", ...APP_NAMES };
const FAILED: SaveResult = { lines: [{ app: "hub", ok: false, message: "The page lost its connection. Refresh to see what was saved." }] };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const check = "size-4 accent-bronze";

interface AppForm {
  on: boolean;
  role: string;
  scope: AppScope;
  /** Woven may change their role and area again. */
  followWoven: boolean;
}
const formOf = (account: AppAccount | null, directory: AppDirectory | null): AppForm => ({
  on: !!account && account.status !== "disabled",
  role: account?.role ?? directory?.roles[0]?.value ?? "",
  scope: account?.scope ?? { level: "", primaryAreaId: null, alsoCoversAreaIds: [] },
  followWoven: false,
});

export function PersonEditor({
  person,
  data,
  save,
  resetPassword,
  onClose,
}: {
  /** null: adding someone. */
  person: Person | null;
  data: PeopleData;
  save: (input: SaveInput) => Promise<SaveResult>;
  resetPassword: (userId: string) => Promise<SaveResult>;
  onClose: () => void;
}) {
  const router = useRouter();
  const hub = person?.hub ?? null;
  const isMe = hub?.id === data.hub.me;
  const directories: Record<AppId, AppDirectory | null> = { sunny: data.apps.sunny.ok ? data.apps.sunny.directory : null, bubbles: data.apps.bubbles.ok ? data.apps.bubbles.directory : null };

  const [name, setName] = useState(person?.name ?? "");
  const [email, setEmail] = useState(person?.email ?? "");
  const [others, setOthers] = useState((hub?.emails ?? []).join(", "));
  const [hubOn, setHubOn] = useState(!!hub && !hub.disabled);
  const [roles, setRoles] = useState<string[]>(hub?.roles ?? []);
  const [meetings, setMeetings] = useState<Record<string, MeetingAccess>>({});
  const [apps, setApps] = useState<Record<AppId, AppForm>>({ sunny: formOf(person?.sunny ?? null, directories.sunny), bubbles: formOf(person?.bubbles ?? null, directories.bubbles) });
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"off" | "password" | null>(null);
  const [problem, setProblem] = useState("");
  const [result, setResult] = useState<SaveResult | null>(null);

  const setApp = (app: AppId, next: Partial<AppForm>) => setApps((a) => ({ ...a, [app]: { ...a[app], ...next } }));
  const emails = others.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const after = rolesAfter(hub?.held ?? [], roles, meetings, data.hub.meetings);
  // An account that is off comes back with what it had; its roles are edited after that.
  const editHub = hubOn && !hub?.disabled;

  const run = async (work: () => Promise<SaveResult>) => {
    setBusy(true);
    setProblem("");
    try {
      setResult(await work());
    } catch {
      setResult(FAILED);
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };

  const submit = () => {
    const clean = name.trim();
    if (!clean) return setProblem("Enter a name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setProblem("Enter an email address.");
    const renamed = !!person && clean !== person.name;
    const hubWas = !!hub && !hub.disabled;
    const hubChanged = hubOn !== hubWas || (editHub && (renamed || !same([...roles].sort(), [...(hub?.roles ?? [])].sort()) || Object.keys(meetings).length > 0 || !same(emails, hub?.emails ?? [])));
    if (editHub && after.length === 0 && hubChanged) return setProblem("Choose at least one Hub role or meeting, or untick Leadership Hub.");
    const input: SaveInput = { name: clean, email: email.trim(), hub: hubChanged ? { id: hub?.id ?? null, on: hubOn, roles, meetings, emails } : null, sunny: null, bubbles: null };
    for (const app of APP_IDS) {
      const account = person?.[app] ?? null;
      const form = apps[app];
      const was = formOf(account, directories[app]);
      if (!directories[app] || (!account && !form.on) || (same(form, was) && !(renamed && form.on))) continue;
      if (form.on && !form.scope.level) return setProblem(`Choose what they cover in ${APP_NAMES[app]}.`);
      if (form.on && form.scope.level !== "global" && !form.scope.primaryAreaId) return setProblem(`Choose their area in ${APP_NAMES[app]}.`);
      const change: AppSave = { id: account?.id ?? null, on: form.on, wasOff: account?.status === "disabled", role: form.role, scope: form.scope, ...(form.followWoven ? { followWoven: true } : {}) };
      input[app] = change;
    }
    if (!input.hub && !input.sunny && !input.bubbles) return setProblem("Nothing has changed.");
    void run(() => save(input));
  };

  const turnOff = () => {
    const input: SaveInput = { name: person!.name, email: person!.email, hub: hub && !hub.disabled ? { id: hub.id, on: false, roles: [], meetings: {}, emails: [] } : null, sunny: null, bubbles: null };
    for (const app of APP_IDS) {
      const account = person![app];
      if (account && account.status !== "disabled") input[app] = { id: account.id, on: false, wasOff: false, role: account.role, scope: account.scope };
    }
    void run(() => save(input));
  };

  const close = () => {
    // The list is read again, so it shows what really happened in each app.
    if (result) router.refresh();
    onClose();
  };

  if (result) {
    return (
      <Modal open title={person?.name ?? name} onClose={close} footer={<Button variant="primary" onClick={close}>Done</Button>}>
        <ul aria-label="What was saved" className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
          {result.lines.map((l) => (
            <li key={l.app} role={l.ok ? undefined : "alert"} className={l.ok ? "" : "font-semibold text-[#8a1c1c]"}>
              <strong>{LINE_NAMES[l.app]}:</strong> {l.message}
            </li>
          ))}
        </ul>
        {result.password && (
          <div className="rounded-xl bg-sunny p-4 text-sm">
            <p className="m-0">Temporary Hub password, shown only now. Give it to them in person or by phone, and ask them to change it after they sign in.</p>
            <code data-testid="temporary-password" className="mt-2 block text-lg font-semibold select-all">
              {result.password}
            </code>
          </div>
        )}
      </Modal>
    );
  }

  if (asking) {
    const off = asking === "off";
    return (
      <Modal
        open
        title={off ? `Turn off ${person!.name} everywhere?` : `Set a new temporary password for ${person!.name}?`}
        onClose={() => setAsking(null)}
        footer={
          <>
            <Button onClick={() => setAsking(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => (off ? turnOff() : void run(() => resetPassword(hub!.id)))}>
              {busy ? "Saving…" : off ? "Turn off" : "Set password"}
            </Button>
          </>
        }
      >
        <p className="m-0 text-sm">
          {off
            ? "They lose access to every app below their name and come off their meetings. Nothing is deleted: scorecards, to-dos, forms and history stay, and you can turn them back on."
            : "Their current Hub password stops working. Ask Sunny and Ask Bubbles are not affected."}
        </p>
      </Modal>
    );
  }

  return (
    <Modal
      open
      wide
      title={person ? `Edit ${person.name}` : "Add person"}
      onClose={onClose}
      footer={
        <>
          {person && !isMe && !isOff(person) && (
            <Button className="mr-auto" disabled={busy} onClick={() => setAsking("off")}>
              Turn off everywhere
            </Button>
          )}
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      {person?.sameName && (
        <p className="m-0 rounded-lg bg-sunny px-4 py-3 text-sm">
          {person.name} is also in the list as {person.sameName}. If that is the same person, add that address under Other emails on their Hub account so they show as one.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" className={inputClass} />
        </Field>
        <Field label={person ? "Email (cannot be changed here)" : "Email"}>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!!person} autoComplete="off" className={inputClass} />
        </Field>
      </div>

      <AppSection title="Leadership Hub" on={hubOn} setOn={setHubOn} disabled={isMe}>
        {hub?.disabled ? (
          <p className="m-0 text-sm text-muted">Saving turns their Hub access back on, with the roles and meetings they had. You can change those after that.</p>
        ) : (
          <>
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="mb-2 text-[13px] font-semibold text-muted">Roles</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {data.hub.roles
                  .filter((r) => r !== "salon_editor" || roles.includes(r))
                  .map((r) => (
                    <label key={r} className="flex items-start gap-2 text-sm">
                      <input type="checkbox" className={cx(check, "mt-0.5")} checked={roles.includes(r)} disabled={isMe && r === "hub_admin"} onChange={(e) => setRoles((list) => (e.target.checked ? [...list, r] : list.filter((x) => x !== r)))} />
                      <span>
                        <span className="font-semibold">{hubRoleLabel(r)}</span>
                        {HUB_ROLE_LABELS[r] && <span className="block text-xs text-muted">{HUB_ROLE_LABELS[r].hint}</span>}
                      </span>
                    </label>
                  ))}
              </div>
            </fieldset>
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="mb-2 text-[13px] font-semibold text-muted">L10 meetings</legend>
              <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                {data.hub.meetings.map((m) => {
                  const was: MeetingAccess = hub?.meetings[m.key] ?? "none";
                  return (
                    <label key={m.key} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0">{m.name}</span>
                      <select
                        value={meetings[m.key] ?? was}
                        onChange={(e) => {
                          const next = e.target.value as MeetingAccess;
                          setMeetings((all) => {
                            const rest = { ...all };
                            delete rest[m.key];
                            return next === was ? rest : { ...rest, [m.key]: next };
                          });
                        }}
                        className={cx(inputClass, "w-44 shrink-0")}
                      >
                        <option value="none">Not on it</option>
                        <option value="attends">Attendee</option>
                        <option value="opens">Can open only</option>
                      </select>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <Field label="Other emails for the same person (separate with commas)">
              <input value={others} onChange={(e) => setOthers(e.target.value)} autoComplete="off" className={inputClass} />
            </Field>
            <p role="status" className="m-0 text-sm">
              <strong>They will open:</strong> {hubAccessSummary(after)}
              {hub && opensWholeHub(hub.held, after) && <span className="block font-semibold text-[#8a1c1c]">This is more than they open today ({hubAccessSummary(hub.held)})</span>}
            </p>
            {hub && !isMe && (
              <Button className="self-start" disabled={busy} onClick={() => setAsking("password")}>
                New temporary password
              </Button>
            )}
          </>
        )}
      </AppSection>

      {APP_IDS.map((app) => {
        const directory = directories[app];
        if (!directory) return null;
        const account = person?.[app] ?? null;
        const self = account?.id === directory.actorId;
        return (
          <AppSection key={app} title={APP_NAMES[app]} on={apps[app].on} setOn={(on) => setApp(app, { on })} disabled={self} note={account && account.email.toLowerCase() !== person!.email ? `Signs in as ${account.email}` : undefined}>
            <AppFields app={app} form={apps[app]} directory={directory} self={self} onChange={(next) => setApp(app, next)} />
            {account?.held && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className={cx(check, "mt-0.5")} checked={apps[app].followWoven} onChange={(e) => setApp(app, { followWoven: e.target.checked })} />
                <span>
                  Let Woven update their role and area again
                  <span className="block text-xs text-muted">They were set here, so the nightly Woven sync leaves them alone.</span>
                </span>
              </label>
            )}
            {account && !account.held && !same([apps[app].role, apps[app].scope], [account.role, account.scope]) && <p className="m-0 text-sm text-muted">Woven will not change this back.</p>}
            {!account && <p className="m-0 text-sm text-muted">They get an email from {APP_NAMES[app]} to set their own password.</p>}
          </AppSection>
        );
      })}
      {problem && (
        <p role="alert" className="m-0 text-sm font-semibold text-[#8a1c1c]">
          {problem}
        </p>
      )}
    </Modal>
  );
}

function AppSection({ title, on, setOn, disabled, note, children }: { title: string; on: boolean; setOn: (on: boolean) => void; disabled: boolean; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-4 border-t border-line pt-4">
      <label className="flex items-center gap-2 font-bold">
        <input type="checkbox" className={check} checked={on} disabled={disabled} onChange={(e) => setOn(e.target.checked)} />
        {title}
        {note && <span className="text-xs font-normal text-muted">{note}</span>}
      </label>
      {on && children}
    </section>
  );
}

function AppFields({ app, form, directory, self, onChange }: { app: AppId; form: AppForm; directory: AppDirectory; self: boolean; onChange: (next: Partial<AppForm>) => void }) {
  const { scope } = form;
  const areas = directory.areas.filter((a) => a.level === scope.level);
  const unit = (directory.levels.find((l) => l.value === scope.level)?.label ?? "Area").toLowerCase();
  // The app takes several areas of one kind, and single salons or stores (its narrowest level) on top of a district.
  const narrowest = directory.levels[directory.levels.length - 1];
  const singles = scope.level === narrowest?.value ? [] : directory.areas.filter((a) => a.level === narrowest?.value);
  const covered = [...(scope.primaryAreaId ? [scope.primaryAreaId] : []), ...scope.alsoCoversAreaIds];
  const main = areas.filter((a) => covered.includes(a.id));
  // The app keeps one area as the main one. It stays while it is ticked; otherwise the first one still ticked takes over.
  const cover = (ids: string[], first = scope.primaryAreaId) => {
    const primaryAreaId = first && ids.includes(first) ? first : (ids.find((id) => areas.some((a) => a.id === id)) ?? null);
    onChange({ scope: { ...scope, primaryAreaId, alsoCoversAreaIds: ids.filter((id) => id !== primaryAreaId) } });
  };
  const tickList = (list: typeof areas) => (
    <div className="grid gap-2 sm:grid-cols-3">
      {list.map((a) => (
        <label key={a.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" className={check} checked={covered.includes(a.id)} onChange={(e) => cover(e.target.checked ? [...covered, a.id] : covered.filter((id) => id !== a.id))} />
          {a.name}
        </label>
      ))}
    </div>
  );
  const label = APP_NAMES[app];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={`${label} role`}>
          <select value={form.role} disabled={self} onChange={(e) => onChange({ role: e.target.value })} className={inputClass}>
            {directory.roles.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`${label} covers`}>
          <select value={scope.level} onChange={(e) => onChange({ scope: { level: e.target.value, primaryAreaId: null, alsoCoversAreaIds: [] } })} className={inputClass}>
            {!scope.level && <option value="">Choose…</option>}
            {directory.levels.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
        {main.length > 1 && (
          <Field label={`${label} main ${unit}`}>
            <select value={scope.primaryAreaId ?? ""} onChange={(e) => cover(covered, e.target.value)} className={inputClass}>
              {main.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      {scope.level && scope.level !== "global" && (
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="mb-2 text-[13px] font-semibold text-muted">
            {label} {unit}s: tick every one they cover ({main.length} ticked)
          </legend>
          {tickList(areas)}
        </fieldset>
      )}
      {scope.primaryAreaId && singles.length > 0 && (
        <details open={singles.some((a) => covered.includes(a.id))}>
          <summary className="cursor-pointer text-[13px] font-semibold text-muted">
            Add single {narrowest.label.toLowerCase()}s outside those {unit}s ({singles.filter((a) => covered.includes(a.id)).length})
          </summary>
          <div className="mt-2">{tickList(singles)}</div>
        </details>
      )}
    </>
  );
}
