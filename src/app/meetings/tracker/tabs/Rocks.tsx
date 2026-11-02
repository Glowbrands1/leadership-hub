"use client";

import { useState } from "react";
import { Button, Card, EmptyState, Field, cx } from "@/components/ui";
import { defaultQuarter, fmtDate, newId, rockGroups, rockScore, type TRock, type TrackerV2 } from "@/lib/tracker/v2";
import { ItemTools, QuarterSelect, StatusField, move, smallInput, type EditFn } from "../parts";
import { quarterIds, quarterLabel } from "./quarters";

/** Rocks by quarter: company rocks, then each owner's; status, notes; the quarter's score. Admins edit everything. */
export function Rocks({ doc, edit, today, quarter, setQuarter }: { doc: TrackerV2; edit?: EditFn; today: string; quarter: string; setQuarter: (q: string) => void }) {
  const ids = quarterIds(doc, today);
  const q = doc.quarters.find((x) => x.id === quarter);
  const score = rockScore(doc.rocks.filter((r) => r.quarter === quarter));
  const groups = rockGroups(doc.rocks, quarter);
  const setRock = (id: string, patch: Partial<TRock>) => edit?.((d) => ({ ...d, rocks: d.rocks.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const nextOrder = () => Math.max(0, ...doc.rocks.filter((r) => r.quarter === quarter).map((r) => r.order)) + 1;
  const addRock = (company: boolean, owner: string) => edit?.((d) => ({ ...d, rocks: [...d.rocks, { id: newId("rock"), company, owner, quarter, status: "hold", title: "", notes: "", order: nextOrder() }] }));
  const setQuarterField = (patch: Partial<NonNullable<typeof q>>) =>
    edit?.((d) =>
      d.quarters.some((x) => x.id === quarter)
        ? { ...d, quarters: d.quarters.map((x) => (x.id === quarter ? { ...x, ...patch } : x)) }
        : { ...d, quarters: [...d.quarters, { id: quarter, label: quarterLabel(d, quarter), meetingDate: "", notes: "", order: d.quarters.length + 1, period: "", year: Number(quarter.slice(0, 4)), ...patch }] },
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold">{quarterLabel(doc, quarter)}</h2>
          <p className="m-0 text-sm text-muted">
            {q?.meetingDate ? `Quarterly meeting ${fmtDate(q.meetingDate)}` : "No quarterly meeting date yet"}
            {quarter === defaultQuarter(doc, today) ? " · current quarter" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-full bg-sunny px-3 py-1.5 text-sm font-bold" data-testid="rock-score">
            {score.n ? `Score ${score.d}/${score.n} (${score.pct}%)` : "No rocks yet"}
          </span>
          <QuarterSelect ids={ids} value={quarter} onChange={setQuarter} labelOf={(id) => quarterLabel(doc, id)} />
        </div>
      </div>

      {edit && <QuarterEditor doc={doc} quarter={quarter} setQuarter={setQuarter} setField={setQuarterField} edit={edit} />}
      {!edit && q?.notes && <p className="m-0 text-sm whitespace-pre-line">{q.notes}</p>}

      {groups.length === 0 && !edit && (
        <EmptyState>
          <b className="text-ink">No rocks for {quarterLabel(doc, quarter)}.</b> {"Rocks are added by a Leadership Hub admin (Edit, or the Quarterly Tracker import)."}
        </EmptyState>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {groups.map((g) => (
          <Card key={g.key} className="flex flex-col gap-2" aria-label={g.title} data-testid="rock-group">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="m-0 text-base font-bold">{g.title}</h3>
              <span className="text-xs font-semibold text-muted">{`${rockScore(g.rocks).d} of ${g.rocks.length} done`}</span>
            </div>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {g.rocks.map((r, i) => (
                <li key={r.id} data-testid="rock-row" className="flex flex-col gap-1.5 border-t border-line/50 pt-2 first:border-t-0 first:pt-0">
                  {edit ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusField status={r.status} onChange={(status) => setRock(r.id, { status })} label={`Status of ${r.title || "this rock"}`} />
                        <input className={cx(smallInput, "min-w-[180px] flex-1")} aria-label="Rock" placeholder="What will be done this quarter" value={r.title} onChange={(e) => setRock(r.id, { title: e.target.value })} />
                        <ItemTools
                          label={r.title || "this rock"}
                          onUp={i > 0 ? () => edit((d) => ({ ...d, rocks: move(d.rocks, g.rocks.map((x) => x.id), r.id, -1) })) : undefined}
                          onDown={i < g.rocks.length - 1 ? () => edit((d) => ({ ...d, rocks: move(d.rocks, g.rocks.map((x) => x.id), r.id, 1) })) : undefined}
                          onDelete={() => edit((d) => ({ ...d, rocks: d.rocks.filter((x) => x.id !== r.id) }))}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {/* Applied on leaving the field: the rock then moves to that owner's group (moving on every keystroke would lose focus). */}
                        <input
                          key={`${r.id}:${r.owner}`}
                          className={cx(smallInput, "w-44")}
                          aria-label={`Owner of ${r.title || "this rock"}`}
                          placeholder="Owner"
                          defaultValue={r.owner}
                          onBlur={(e) => e.target.value !== r.owner && setRock(r.id, { owner: e.target.value.trim() })}
                          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                        />
                        <label className="flex min-h-11 items-center gap-2 text-xs font-semibold text-muted">
                          <input type="checkbox" className="size-4 accent-[#7a5c0f]" checked={r.company} onChange={(e) => setRock(r.id, { company: e.target.checked })} />
                          Company rock
                        </label>
                        <input className={cx(smallInput, "min-w-[180px] flex-1")} aria-label={`Notes on ${r.title || "this rock"}`} placeholder="Notes" value={r.notes} onChange={(e) => setRock(r.id, { notes: e.target.value })} />
                      </div>
                    </>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 text-sm">
                        <span className="font-semibold">{r.title}</span>
                        {g.company && r.owner && <span className="text-muted">{` · ${r.owner}`}</span>}
                        {r.notes && <span className="mt-0.5 block text-xs whitespace-pre-line text-muted">{r.notes}</span>}
                      </span>
                      <StatusField status={r.status} label={`Status of ${r.title}`} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {edit && (
              <div>
                <Button variant="outline" onClick={() => addRock(g.company, g.company ? "" : g.title === "Not assigned" ? "" : g.title)}>
                  {g.company ? "Add a company rock" : `Add a rock for ${g.title}`}
                </Button>
              </div>
            )}
          </Card>
        ))}
      </div>
      {edit && <NewOwner onAdd={(owner) => addRock(false, owner)} hasCompany={groups.some((g) => g.company)} onAddCompany={() => addRock(true, "")} />}
    </div>
  );
}

function NewOwner({ onAdd, hasCompany, onAddCompany }: { onAdd: (owner: string) => void; hasCompany: boolean; onAddCompany: () => void }) {
  const [owner, setOwner] = useState("");
  return (
    <Card className="flex flex-wrap items-end gap-3">
      <div className="w-56">
        <Field label="New rock for">
          <input className={smallInput} placeholder="Owner's name" value={owner} onChange={(e) => setOwner(e.target.value)} />
        </Field>
      </div>
      <Button
        variant="outline"
        disabled={!owner.trim()}
        onClick={() => {
          onAdd(owner.trim());
          setOwner("");
        }}
      >
        Add rock
      </Button>
      {!hasCompany && (
        <Button variant="outline" onClick={onAddCompany}>
          Add a company rock
        </Button>
      )}
      <p className="m-0 basis-full text-xs text-muted">A rock with no text is left out when you save.</p>
    </Card>
  );
}

/** The quarter's own fields, making it the current quarter, and adding a quarter. */
function QuarterEditor({ doc, quarter, setQuarter, setField, edit }: { doc: TrackerV2; quarter: string; setQuarter: (q: string) => void; setField: (p: { label?: string; meetingDate?: string; period?: string; notes?: string }) => void; edit: EditFn }) {
  const q = doc.quarters.find((x) => x.id === quarter);
  const [newQ, setNewQ] = useState("");
  const current = doc.settings.currentQuarter === quarter;
  return (
    <Card className="flex flex-col gap-3" aria-label="Quarter details">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Label">
          <input className={smallInput} value={q?.label ?? quarterLabel(doc, quarter)} onChange={(e) => setField({ label: e.target.value })} />
        </Field>
        <Field label="Quarterly meeting date">
          <input className={smallInput} type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(q?.meetingDate ?? "") ? q!.meetingDate : ""} onChange={(e) => setField({ meetingDate: e.target.value })} />
        </Field>
        <Field label="Period">
          <input className={smallInput} placeholder="e.g. Jul–Sep" value={q?.period ?? ""} onChange={(e) => setField({ period: e.target.value })} />
        </Field>
      </div>
      <Field label="Quarter notes">
        <textarea className={cx(smallInput, "min-h-16 py-2")} value={q?.notes ?? ""} onChange={(e) => setField({ notes: e.target.value })} />
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Button variant="outline" disabled={current} onClick={() => edit((d) => ({ ...d, settings: { ...d.settings, currentQuarter: quarter, year: Number(quarter.slice(0, 4)) } }))}>
          {current ? "This is the current quarter" : "Make this the current quarter"}
        </Button>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-muted">
          Add a quarter
          <input className={cx(smallInput, "w-36")} placeholder="2027-Q1" value={newQ} onChange={(e) => setNewQ(e.target.value.toUpperCase().replace(/\s/g, ""))} />
        </label>
        <Button
          variant="outline"
          disabled={!/^\d{4}-Q[1-4]$/.test(newQ) || doc.quarters.some((x) => x.id === newQ)}
          onClick={() => {
            edit((d) => ({ ...d, quarters: [...d.quarters, { id: newQ, label: `Q${newQ.slice(6)} ${newQ.slice(0, 4)}`, meetingDate: "", notes: "", order: d.quarters.length + 1, period: "", year: Number(newQ.slice(0, 4)) }] }));
            setQuarter(newQ);
            setNewQ("");
          }}
        >
          Add quarter
        </Button>
      </div>
    </Card>
  );
}
