"use client";

import { useState } from "react";
import { Button, Card, EmptyState, Field, cx, inputClass, numClass, tableClass } from "@/components/ui";
import { COMPETENCIES, COMPETENCY_LABEL, type Competency } from "@/lib/tracker/tracker";
import { fmtDate, newId, type TBehavior, type TPulse, type TrackerV2 } from "@/lib/tracker/v2";
import { ItemTools, NumInput, ScrollCard, TIGHT, smallInput, type EditFn } from "../parts";

/** What each of the five behaviours of a cohesive team means (Lencioni), as the Quarterly Tracker app describes them. */
export const COMPETENCY_HINT: Record<Competency, string> = {
  trust: "Vulnerability: admitting mistakes, asking for help.",
  conflict: "Healthy debate about ideas, not people.",
  commitment: "Clarity and buy-in on decisions, even after disagreement.",
  accountability: "Peers call out each other's performance and behaviour.",
  results: "The team's results come before individual goals.",
};

const pulsesNewest = (ps: TPulse[]) => [...ps].sort((a, b) => b.date.localeCompare(a.date));
const compLabel = (c: string) => COMPETENCY_LABEL[c as Competency] ?? (c || "—");

/** The lowest-scoring behaviours of a pulse (where to focus), lowest first. */
export function focusOf(p: TPulse, count = 5): TBehavior[] {
  return p.behaviors
    .filter((b) => b.score !== null)
    .sort((a, b) => a.score! - b.score! || (a.n ?? 99) - (b.n ?? 99))
    .slice(0, count);
}

/** Team health: the five competencies, one pulse at a time (all its behaviours), the trend, and where to focus. */
export function TeamHealth({ doc, edit, today }: { doc: TrackerV2; edit?: EditFn; today: string }) {
  const pulses = pulsesNewest(doc.teamhealth);
  const [selected, setSelected] = useState<string | null>(null);
  const p = pulses.find((x) => x.id === selected) ?? pulses[0];
  const setPulse = (id: string, patch: Partial<TPulse>) => edit?.((d) => ({ ...d, teamhealth: d.teamhealth.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const setB = (bid: string, patch: Partial<TBehavior>) => p && setPulse(p.id, { behaviors: p.behaviors.map((b) => (b.id === bid ? { ...b, ...patch } : b)) });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold">Team health</h2>
          <p className="m-0 text-sm text-muted">The five behaviours of a cohesive team, measured by a pulse survey.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pulses.length > 0 && (
            <label className="flex items-center gap-2 text-[13px] font-semibold text-muted">
              Pulse
              <select className={cx(inputClass, "min-h-11 w-auto")} value={p?.id ?? ""} onChange={(e) => setSelected(e.target.value)}>
                {pulses.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.date ? fmtDate(x.date) : "(no date)"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {edit && (
            <Button
              variant="outline"
              onClick={() => {
                const id = newId("pulse");
                edit((d) => ({ ...d, teamhealth: [...d.teamhealth, { id, date: today, overall: null, notes: "", scores: blank(), pcts: blank(), behaviors: [] }] }));
                setSelected(id);
              }}
            >
              Add a pulse
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {COMPETENCIES.map((c) => (
          <Card key={c} className="flex flex-col gap-1" aria-label={COMPETENCY_LABEL[c]} data-testid="competency">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="m-0 text-sm font-bold">{COMPETENCY_LABEL[c]}</h3>
              {p && !edit && (
                <span className="font-mono text-sm font-bold tabular-nums">
                  {p.scores[c] ?? "—"}
                  {p.pcts[c] !== null && <span className="ml-1 text-xs font-normal text-muted">{`${p.pcts[c]}%`}</span>}
                </span>
              )}
            </div>
            <p className="m-0 text-xs text-muted">{COMPETENCY_HINT[c]}</p>
            {p && edit && (
              <div className="mt-1 grid grid-cols-2 gap-2">
                <Field label="Score">
                  <NumInput className={smallInput} aria-label={`${COMPETENCY_LABEL[c]} score`} value={p.scores[c]} onChange={(v) => setPulse(p.id, { scores: { ...p.scores, [c]: v } })} />
                </Field>
                <Field label="%">
                  <NumInput className={smallInput} aria-label={`${COMPETENCY_LABEL[c]} percent`} value={p.pcts[c]} onChange={(v) => setPulse(p.id, { pcts: { ...p.pcts, [c]: v } })} />
                </Field>
              </div>
            )}
            {p && !edit && p.pcts[c] !== null && (
              <span aria-hidden className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-line/60">
                <span className="block h-full rounded-full bg-gold" style={{ width: `${Math.max(0, Math.min(100, p.pcts[c]!))}%` }} />
              </span>
            )}
          </Card>
        ))}
      </div>

      {!p ? (
        <EmptyState>
          <b className="text-ink">No pulse yet.</b> {edit ? "Add a pulse to enter its scores and behaviours." : "Pulses come from the Quarterly Tracker import, or an admin adds them with Edit."}
        </EmptyState>
      ) : (
        <>
          <Card className="flex flex-col gap-3" aria-label={`Pulse ${p.date}`} data-testid="pulse">
            {edit ? (
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-44">
                  <Field label="Pulse date">
                    <input className={smallInput} type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : ""} onChange={(e) => setPulse(p.id, { date: e.target.value })} />
                  </Field>
                </div>
                <div className="w-32">
                  <Field label="Overall %">
                    <NumInput className={smallInput} value={p.overall} onChange={(v) => setPulse(p.id, { overall: v })} />
                  </Field>
                </div>
                <div className="min-w-[220px] flex-1">
                  <Field label="Notes">
                    <input className={smallInput} value={p.notes} onChange={(e) => setPulse(p.id, { notes: e.target.value })} />
                  </Field>
                </div>
                <ItemTools label={`the pulse of ${p.date || "no date"}`} onDelete={() => (edit((d) => ({ ...d, teamhealth: d.teamhealth.filter((x) => x.id !== p.id) })), setSelected(null))} />
              </div>
            ) : (
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 className="m-0 text-lg font-bold">{`Pulse ${p.date ? fmtDate(p.date) : "(no date)"}`}</h3>
                  {p.notes && <p className="m-0 mt-1 text-sm whitespace-pre-line">{p.notes}</p>}
                </div>
                <div className="text-right" data-testid="pulse-overall">
                  <div className="text-[11px] font-bold tracking-wide text-muted uppercase">Overall</div>
                  <div className="text-3xl font-bold">{p.overall === null ? "—" : `${p.overall}%`}</div>
                </div>
              </div>
            )}
          </Card>

          {!edit && focusOf(p).length > 0 && (
            <Card className="flex flex-col gap-2" aria-label="Where to focus">
              <h3 className="m-0 text-base font-bold">Where to focus</h3>
              <p className="m-0 text-xs text-muted">The lowest-scoring behaviours in this pulse.</p>
              <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                {focusOf(p).map((b) => (
                  <li key={b.id} className="flex items-start justify-between gap-3 text-sm" data-testid="focus">
                    <span className="min-w-0">
                      <b>{b.text}</b>
                      <span className="text-muted">{` · ${compLabel(b.comp)}${b.owners ? ` · ${b.owners}` : ""}`}</span>
                    </span>
                    <span className="rounded-full bg-warn px-2.5 py-0.5 font-mono text-xs font-bold text-warn-ink tabular-nums">{b.score}</span>
                  </li>
                ))}
              </ol>
            </Card>
          )}

          <section aria-label="Behaviours" className="flex flex-col gap-2">
            <h3 className="m-0 text-base font-bold">{`Behaviours (${p.behaviors.length})`}</h3>
            {edit ? (
              <>
                {[...p.behaviors]
                  .sort((a, b) => (a.n ?? 999) - (b.n ?? 999))
                  .map((b) => (
                    <Card key={b.id} className="flex flex-wrap items-end gap-2 py-3" data-testid="behavior-edit">
                      <div className="w-16">
                        <Field label="No.">
                          <NumInput className={smallInput} value={b.n} onChange={(v) => setB(b.id, { n: v })} />
                        </Field>
                      </div>
                      <div className="w-40">
                        <Field label="Competency">
                          <select className={smallInput} value={b.comp} onChange={(e) => setB(b.id, { comp: e.target.value })}>
                            {COMPETENCIES.map((c) => (
                              <option key={c} value={c}>
                                {COMPETENCY_LABEL[c]}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>
                      <div className="min-w-[220px] flex-[3]">
                        <Field label="Behaviour">
                          <input className={smallInput} value={b.text} onChange={(e) => setB(b.id, { text: e.target.value })} />
                        </Field>
                      </div>
                      <div className="w-20">
                        <Field label="Score">
                          <NumInput className={smallInput} aria-label={`Score of ${b.text || "this behaviour"}`} value={b.score} onChange={(v) => setB(b.id, { score: v })} />
                        </Field>
                      </div>
                      <div className="min-w-[160px] flex-1">
                        <Field label="Owners">
                          <input className={smallInput} value={b.owners} onChange={(e) => setB(b.id, { owners: e.target.value })} />
                        </Field>
                      </div>
                      <ItemTools label={b.text || "this behaviour"} onDelete={() => setPulse(p.id, { behaviors: p.behaviors.filter((x) => x.id !== b.id) })} />
                    </Card>
                  ))}
                <div>
                  <Button variant="outline" onClick={() => setPulse(p.id, { behaviors: [...p.behaviors, { id: newId("b"), comp: "trust", n: Math.max(0, ...p.behaviors.map((b) => b.n ?? 0)) + 1, owners: "", score: null, text: "" }] })}>
                    Add a behaviour
                  </Button>
                  <p className="m-0 mt-1 text-xs text-muted">A behaviour with no text is left out when you save.</p>
                </div>
              </>
            ) : p.behaviors.length ? (
              <ScrollCard label="Behaviours">
                <table className={cx(tableClass, TIGHT, "min-w-[640px]")} aria-label={`Behaviours, pulse ${p.date}`}>
                  <thead>
                    <tr>
                      <th scope="col" className={numClass}>No.</th>
                      <th scope="col">Behaviour</th>
                      <th scope="col">Competency</th>
                      <th scope="col">Owners</th>
                      <th scope="col" className={numClass}>Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...p.behaviors]
                      .sort((a, b) => (a.n ?? 999) - (b.n ?? 999))
                      .map((b) => (
                        <tr key={b.id} data-testid="behavior">
                          <td className={numClass}>{b.n ?? "—"}</td>
                          <th scope="row" className="min-w-[220px] text-left font-semibold">
                            {b.text}
                          </th>
                          <td className="whitespace-nowrap">{compLabel(b.comp)}</td>
                          <td>{b.owners || <span className="text-muted">—</span>}</td>
                          <td className={cx(numClass, "font-bold")}>{b.score ?? "—"}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </ScrollCard>
            ) : (
              <p className="m-0 text-sm text-muted">This pulse has no behaviour scores (only the five competencies).</p>
            )}
          </section>

          {!edit && pulses.length > 0 && (
            <ScrollCard label="Trend across pulses">
              <table className={cx(tableClass, TIGHT, "min-w-[640px]")} aria-label="Trend across pulses">
                <thead>
                  <tr>
                    <th scope="col">Pulse</th>
                    <th scope="col" className={numClass}>Overall</th>
                    {COMPETENCIES.map((c) => (
                      <th key={c} scope="col" className={numClass}>
                        {COMPETENCY_LABEL[c]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...pulses].reverse().map((x) => (
                    <tr key={x.id} data-testid="trend-row" aria-current={x.id === p.id ? "true" : undefined} className={cx(x.id === p.id && "bg-sunny/50")}>
                      <th scope="row" className="text-left font-semibold whitespace-nowrap">
                        {x.date ? fmtDate(x.date) : "(no date)"}
                      </th>
                      <td className={cx(numClass, "font-bold")}>{x.overall === null ? "—" : `${x.overall}%`}</td>
                      {COMPETENCIES.map((c) => (
                        <td key={c} className={numClass}>
                          {x.pcts[c] !== null ? `${x.pcts[c]}%` : (x.scores[c] ?? "—")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="m-0 px-4 pb-3 text-xs text-muted">Oldest first. Each competency shows its percentage (or its score when the pulse has no percentage).</p>
            </ScrollCard>
          )}
        </>
      )}
    </div>
  );
}

function blank(): Record<Competency, number | null> {
  return { trust: null, conflict: null, commitment: null, accountability: null, results: null };
}
