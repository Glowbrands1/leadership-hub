"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button, Card, cx, EmptyState, Field, inputClass, Modal, tableClass, tableHeadClass } from "@/components/ui";
import type { PeopleData } from "@/lib/people/data.server";
import { APP_IDS, APP_NAMES, dayLabel, nextMonth, type AppDirectory, type AppId, type DistrictBoard, type DistrictChange, type SaveResult, type SdScorecard } from "@/lib/people/types";

/**
 * The districts of Ask Sunny's salons and Ask Bubbles' stores (Madeline, 25 Dec 2026: "update districts on our own for
 * reporting"), and which SD L10 carries each salon's scorecard rows. Each app keeps its own districts; every change has a
 * first day and never touches an earlier report.
 */
const UNITS: Record<AppId, { one: string; many: string }> = { sunny: { one: "salon", many: "salons" }, bubbles: { one: "store", many: "stores" } };
const LOST: SaveResult = { lines: [{ app: "hub", ok: false, message: "The page lost its connection. Refresh to see what was saved." }] };
const NEW = "\u0000new";

type Open =
  | { what: "move"; app: AppId; to: string }
  | { what: "manager"; app: AppId; district: string }
  | { what: "cancel"; app: AppId; id: string; text: string }
  | { what: "scorecard"; from: SdScorecard; salon: string };

export function DistrictsView({ data, change, moveScorecard }: { data: PeopleData; change: (app: AppId, c: DistrictChange) => Promise<SaveResult>; moveScorecard: (from: string, to: string, salon: string, owner: string) => Promise<SaveResult> }) {
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const ofApp = (app: AppId) => {
    const res = data.apps[app];
    return res.ok && res.directory.districts ? { directory: res.directory, board: res.directory.districts } : null;
  };

  let dialog: ReactNode = null;
  if (open?.what === "scorecard") dialog = <MoveRows {...open} all={data.scorecards ?? []} owners={ofApp("sunny")?.directory ?? null} onClose={close} save={moveScorecard} />;
  else if (open) {
    const app = ofApp(open.app)!;
    const save = (c: DistrictChange) => change(open.app, c);
    if (open.what === "move") dialog = <MoveModal app={open.app} {...app} to={open.to} onClose={close} save={save} />;
    if (open.what === "manager") dialog = <ManagerModal {...app} district={open.district} onClose={close} save={save} />;
    if (open.what === "cancel") {
      dialog = (
        <Dialog title="Cancel this change?" action="Cancel the change" onClose={close} submit={() => save({ action: "district_cancel", id: open.id })}>
          <p className="m-0 text-sm">{open.text} It has not started, so nothing else changes.</p>
        </Dialog>
      );
    }
  }

  return (
    <>
      {APP_IDS.map((app) => {
        if (!data.apps[app].ok) return null;
        const found = ofApp(app);
        return (
          <section key={app} aria-label={`${APP_NAMES[app]} districts`} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-lg">{APP_NAMES[app]}</h2>
              {found && <Button onClick={() => setOpen({ what: "move", app, to: NEW })}>New district</Button>}
            </div>
            {found ? <Board app={app} {...found} open={setOpen} /> : <EmptyState>Districts are not set up in {APP_NAMES[app]} yet: its database update has not been run.</EmptyState>}
          </section>
        );
      })}
      {data.scorecards && data.scorecards.some((m) => m.salons.length > 0) && (
        <section aria-label="SD L10 scorecards" className="flex flex-col gap-3">
          <div>
            <h2 className="m-0 text-lg">SD L10 scorecards</h2>
            <p className="m-0 text-sm text-muted">Changing a district does not move a salon&apos;s scorecard rows. Move them here, between meetings, for the first week they belong to the new L10. To move the people, edit their L10 meetings.</p>
          </div>
          <Card className="overflow-x-auto p-0">
            <table className={cx(tableClass, "min-w-[560px]")}>
              <thead className={tableHeadClass}>
                <tr>
                  <th scope="col">Meeting</th>
                  <th scope="col">Salons on its scorecard</th>
                </tr>
              </thead>
              <tbody>
                {data.scorecards.map((m) => (
                  <tr key={m.key} className="align-top">
                    <th scope="row">{m.name}</th>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        {m.salons.map((salon) => (
                          <Button key={salon} aria-label={`Move ${salon}'s scorecard rows`} onClick={() => setOpen({ what: "scorecard", from: m, salon })}>
                            {salon}
                          </Button>
                        ))}
                        {m.salons.length === 0 && <span className="text-muted">None</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      )}
      {dialog}
    </>
  );
}

const namesIn = (directory: AppDirectory) => {
  const names = new Map(directory.areas.map((a) => [a.id, a.name]));
  return (id: string) => names.get(id) ?? id;
};

function sentence(c: DistrictBoard["changes"][number], nameOf: (id: string) => string): string {
  if (c.kind === "manager") return c.manager ? `${c.manager} runs ${c.to}.` : `Nobody runs ${c.to}.`;
  return `${nameOf(c.locationId!)} moves${c.from ? ` from ${c.from}` : ""} to ${c.to}.`;
}

function Board({ app, directory, board, open }: { app: AppId; directory: AppDirectory; board: DistrictBoard; open: (next: Open) => void }) {
  const unit = UNITS[app];
  const nameOf = namesIn(directory);
  const list = (ids: readonly string[]) => ids.map(nameOf).sort().join(", ");
  return (
    <>
      <Card className="overflow-x-auto p-0">
        <table className={cx(tableClass, "min-w-[720px]")}>
          <thead className={tableHeadClass}>
            <tr>
              <th scope="col">District</th>
              <th scope="col">Run by</th>
              <th scope="col" className="capitalize">
                {unit.many}
              </th>
              <th scope="col">
                <span className="sr-only">Change</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {board.districts.map((d) => (
              <tr key={d.name} className="align-top">
                <th scope="row">{d.name}</th>
                <td>{d.manager ?? <span className="text-muted">Nobody</span>}</td>
                <td>{list(d.locationIds)}</td>
                <td>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button aria-label={`Move ${unit.many} to ${d.name}`} onClick={() => open({ what: "move", app, to: d.name })}>
                      Move {unit.many} here
                    </Button>
                    <Button aria-label={`Change who runs ${d.name}`} onClick={() => open({ what: "manager", app, district: d.name })}>
                      Change who runs it
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
            {board.unassigned.length > 0 && (
              <tr className="align-top">
                <th scope="row" className="text-muted">
                  No district set
                </th>
                <td />
                <td>{list(board.unassigned)}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      {board.changes.length > 0 && (
        <ul aria-label={`${APP_NAMES[app]} district changes`} className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
          {board.changes.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <strong>{c.started ? `Since ${dayLabel(c.effective)}` : `From ${dayLabel(c.effective)}`}</strong>
              <span>{sentence(c, nameOf)}</span>
              <span className="text-xs text-muted">{c.by}</span>
              {!c.started && (
                <Button aria-label={`Cancel: ${sentence(c, nameOf)}`} onClick={() => open({ what: "cancel", app, id: c.id, text: sentence(c, nameOf) })}>
                  Cancel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** One form and what came of it. `submit` returns a sentence when something is missing. */
function Dialog({ title, action, onClose, submit, children }: { title: string; action: string; onClose: () => void; submit: () => Promise<SaveResult> | string; children: ReactNode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const run = async () => {
    const work = submit();
    if (typeof work === "string") return setProblem(work);
    setBusy(true);
    setProblem("");
    const { lines } = await work.catch(() => LOST);
    setBusy(false);
    const message = lines.map((l) => l.message).join(" ");
    if (lines.every((l) => l.ok)) setDone(message);
    else setProblem(message);
  };
  const finish = () => {
    router.refresh();
    onClose();
  };
  if (done !== null) {
    return (
      <Modal open title={title} onClose={finish} footer={<Button variant="primary" onClick={finish}>Done</Button>}>
        <p role="status" className="m-0 text-sm">
          {done}
        </p>
      </Modal>
    );
  }
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Back
          </Button>
          <Button variant="primary" onClick={() => void run()} disabled={busy}>
            {busy ? "Saving…" : action}
          </Button>
        </>
      }
    >
      {children}
      {problem && (
        <p role="alert" className="m-0 text-sm font-semibold text-[#8a1c1c]">
          {problem}
        </p>
      )}
    </Modal>
  );
}

function FirstDay({ board, value, onChange }: { board: DistrictBoard; value: string; onChange: (day: string) => void }) {
  return (
    <>
      <Field label="First day">
        <input type="date" value={value} min={board.earliest} onChange={(e) => onChange(e.target.value)} className={inputClass} />
      </Field>
      <p className="m-0 text-sm text-muted">Reports for a period that ends on or after this day use the new district. Earlier reports keep the old one. Woven is not changed.</p>
    </>
  );
}

function Runner({ directory, value, onChange }: { directory: AppDirectory; value: string; onChange: (id: string) => void }) {
  const people = directory.users.filter((u) => u.status !== "disabled").sort((a, b) => a.displayName.localeCompare(b.displayName));
  return (
    <Field label="Who runs it">
      <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">Nobody</option>
        {people.map((u) => (
          <option key={u.id} value={u.id}>
            {u.displayName}
          </option>
        ))}
      </select>
    </Field>
  );
}

function MoveModal({ app, directory, board, to, onClose, save }: { app: AppId; directory: AppDirectory; board: DistrictBoard; to: string; onClose: () => void; save: (c: DistrictChange) => Promise<SaveResult> }) {
  const unit = UNITS[app];
  const isNew = to === NEW;
  const nameOf = namesIn(directory);
  const [name, setName] = useState("");
  const [runner, setRunner] = useState("");
  const [day, setDay] = useState(nextMonth(board.today));
  const [picked, setPicked] = useState<string[]>([]);
  const choices = [...board.districts.filter((d) => d.name !== to).flatMap((d) => d.locationIds.map((id) => ({ id, now: d.name }))), ...board.unassigned.map((id) => ({ id, now: "no district" }))].sort((a, b) => nameOf(a.id).localeCompare(nameOf(b.id)));
  return (
    <Dialog
      title={isNew ? "New district" : `Move ${unit.many} to ${to}`}
      action="Save"
      onClose={onClose}
      submit={() => {
        if (isNew && name.trim().length < 2) return "Give the district a name.";
        if (picked.length === 0) return `Choose at least one ${unit.one}.`;
        if (!day) return "Choose the first day.";
        return save({ action: "district_move", locationIds: picked, district: isNew ? name.trim() : to, effective: day, managerId: isNew && runner ? runner : null });
      }}
    >
      {isNew && (
        <>
          <Field label="District name">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" className={inputClass} />
          </Field>
          <Runner directory={directory} value={runner} onChange={setRunner} />
        </>
      )}
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="mb-2 text-[13px] font-semibold text-muted capitalize">{unit.many}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {choices.map((c) => (
            <label key={c.id} className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-bronze" checked={picked.includes(c.id)} onChange={(e) => setPicked((all) => (e.target.checked ? [...all, c.id] : all.filter((x) => x !== c.id)))} />
              <span>
                {nameOf(c.id)}
                <span className="block text-xs text-muted">now in {c.now}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <FirstDay board={board} value={day} onChange={setDay} />
    </Dialog>
  );
}

function ManagerModal({ directory, board, district, onClose, save }: { directory: AppDirectory; board: DistrictBoard; district: string; onClose: () => void; save: (c: DistrictChange) => Promise<SaveResult> }) {
  const now = board.districts.find((d) => d.name === district)?.manager ?? null;
  const [runner, setRunner] = useState(directory.users.find((u) => u.displayName === now)?.id ?? "");
  const [day, setDay] = useState(nextMonth(board.today));
  return (
    <Dialog title={`Who runs ${district}`} action="Save" onClose={onClose} submit={() => (day ? save({ action: "district_manager", district, managerId: runner || null, effective: day }) : "Choose the first day.")}>
      <p className="m-0 text-sm">Now: {now ?? "nobody"}.</p>
      <Runner directory={directory} value={runner} onChange={setRunner} />
      <FirstDay board={board} value={day} onChange={setDay} />
      <p className="m-0 text-sm text-muted">From that day a District Manager sees the forms of the district they run, and no longer the ones they handed over, even if Woven still lists them.</p>
    </Dialog>
  );
}

function MoveRows({ from, salon, all, owners, onClose, save }: { from: SdScorecard; salon: string; all: SdScorecard[]; owners: AppDirectory | null; onClose: () => void; save: (from: string, to: string, salon: string, owner: string) => Promise<SaveResult> }) {
  const [to, setTo] = useState("");
  const [owner, setOwner] = useState("");
  const names = [...new Set((owners?.users ?? []).filter((u) => u.status !== "disabled").map((u) => u.displayName))].sort();
  return (
    <Dialog title={`Move ${salon}'s scorecard rows`} action="Move" onClose={onClose} submit={() => (!to ? "Choose the L10 they go to." : !owner.trim() ? "Say who owns them there." : save(from.key, to, salon, owner.trim()))}>
      <p className="m-0 text-sm">They leave {from.name} now, with every past week.</p>
      <Field label="Move to">
        <select value={to} onChange={(e) => setTo(e.target.value)} className={inputClass}>
          <option value="">Choose…</option>
          {all
            .filter((m) => m.key !== from.key)
            .map((m) => (
              <option key={m.key} value={m.key}>
                {m.name}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Owner of the rows">
        <input value={owner} onChange={(e) => setOwner(e.target.value)} list="row-owners" maxLength={80} autoComplete="off" className={inputClass} />
      </Field>
      <datalist id="row-owners">
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </Dialog>
  );
}
