"use client";

import Link from "next/link";
import { Button, Card, EmptyState, Field, cx, numClass, tableClass } from "@/components/ui";
import type { Vto } from "@/lib/meetings/types";
import { fmtDate, newId, type Flywheel, type KeyPerson, type Swott, type TrackerV2 } from "@/lib/tracker/v2";
import { ItemTools, ScrollCard, TIGHT, smallInput, type EditFn } from "../parts";

type Tab = "overview" | "rocks" | "goals" | "plan" | "issues" | "health" | "reference";

const SWOTT: { key: keyof Omit<Swott, "date" | "subtitle">; title: string }[] = [
  { key: "strengths", title: "Strengths" },
  { key: "weaknesses", title: "Weaknesses" },
  { key: "opportunities", title: "Opportunities" },
  { key: "threats", title: "Threats" },
  { key: "trends", title: "Trends" },
];

/** Where a 1–3 score falls (low, mid, high). The tracker app's own thresholds replace this once confirmed. */
export const band = (v: number | null): 0 | 1 | 2 | null => (v === null ? null : v <= 1 ? 0 : v >= 3 ? 2 : 1);

/**
 * The business plan for reference: vision, mission, niche and core values (from the Business Plan page), how the plan
 * cascades, marketing by brand, the brand flywheels, the S.W.O.T.T. and the key people assessment.
 */
export function Reference({ doc, edit, vto, canEditPlan, goTo }: { doc: TrackerV2; edit?: EditFn; vto: Vto | null; canEditPlan: boolean; goTo: (t: Tab) => void }) {
  const ref = doc.plan.reference;
  const setRef = (patch: Partial<TrackerV2["plan"]["reference"]>) => edit?.((d) => ({ ...d, plan: { ...d.plan, reference: { ...d.plan.reference, ...patch } } }));
  const values = (vto?.coreValues ?? []).filter((v) => v.name || v.desc);
  const brands = (vto?.brands ?? []).filter((b) => b.brand);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold">Business plan</h2>
          <p className="m-0 text-sm text-muted">{`Vision, mission, niche, core values and marketing by brand come from the Business Plan page${vto?.revised ? ` (revised ${fmtDate(vto.revised)})` : ""}.`}</p>
        </div>
        {canEditPlan && (
          <Link href="/business-plan" className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-bronze-deep hover:underline">
            Edit on the Business Plan page
          </Link>
        )}
      </div>

      {vto === null ? (
        <EmptyState>
          <b className="text-ink">The Business Plan is not available to you.</b> {"It belongs to the Leadership L10."}
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              ["Vision", vto.vision],
              ["Mission", vto.purpose],
              ["Niche", vto.niche],
            ].map(([title, value]) => (
              <Card key={title} className="flex flex-col gap-1.5" aria-label={title}>
                <h3 className="m-0 text-xs font-bold tracking-[0.12em] text-bronze-deep uppercase">{title}</h3>
                <p className="m-0 text-sm whitespace-pre-line">{value || <span className="text-muted">Not written yet.</span>}</p>
              </Card>
            ))}
          </div>
          <Card className="flex flex-col gap-2" aria-label="Core values">
            <h3 className="m-0 text-base font-bold">Core values</h3>
            {values.length ? (
              <ol className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
                {values.map((v, i) => (
                  <li key={v.id} className="flex gap-3" data-testid="core-value">
                    <span aria-hidden className="inline-flex size-8 flex-none items-center justify-center rounded-full bg-ink text-sm font-bold text-gold-head">
                      {i + 1}
                    </span>
                    <span className="min-w-0 text-sm">
                      <b className="block">{v.name}</b>
                      {v.desc && <span className="text-muted">{v.desc}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="m-0 text-sm text-muted">No core values yet.</p>
            )}
          </Card>
        </>
      )}

      <section aria-label="How the plan cascades" className="flex flex-col gap-2">
        <h3 className="m-0 text-base font-bold">How the plan cascades</h3>
        <ol className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 xl:grid-cols-5">
          {[
            { title: "Vision & values", hint: "Who we are, where we are going", href: "/business-plan" as const },
            { title: "3-year plan", hint: "Revenue, measurables, what it looks like", tab: "plan" as const },
            { title: "Annual goals", hint: "This year's goals and measurables", tab: "goals" as const },
            { title: "Quarterly rocks", hint: "This quarter's priorities", tab: "rocks" as const },
            { title: "Weekly L10", hint: "Scorecard, rocks, issues every week", href: "/meetings/leadership" as const },
          ].map((c, i) => (
            <li key={c.title}>
              {"tab" in c ? (
                <button type="button" onClick={() => goTo(c.tab!)} className="glass-tile flex h-full min-h-11 w-full flex-col gap-0.5 rounded-2xl px-4 py-3 text-left hover:ring-2 hover:ring-bronze/40">
                  <span className="text-xs font-bold text-bronze-deep">{`${i + 1}`}</span>
                  <b className="text-sm">{c.title}</b>
                  <span className="text-xs text-muted">{c.hint}</span>
                </button>
              ) : (
                <Link href={c.href!} className="glass-tile flex h-full min-h-11 flex-col gap-0.5 rounded-2xl px-4 py-3 hover:ring-2 hover:ring-bronze/40">
                  <span className="text-xs font-bold text-bronze-deep">{`${i + 1}`}</span>
                  <b className="text-sm">{c.title}</b>
                  <span className="text-xs text-muted">{c.hint}</span>
                </Link>
              )}
            </li>
          ))}
        </ol>
      </section>

      {brands.length > 0 && (
        <section aria-label="Marketing by brand" className="flex flex-col gap-2">
          <h3 className="m-0 text-base font-bold">Marketing strategy by brand</h3>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {brands.map((b) => (
              <Card key={b.id} className="flex flex-col gap-2" aria-label={b.brand} data-testid="brand">
                <h4 className="m-0 text-lg font-bold">{b.brand}</h4>
                <dl className="m-0 grid grid-cols-1 gap-2 text-sm">
                  <div>
                    <dt className="text-xs font-bold tracking-wide text-muted uppercase">Who we&apos;re for</dt>
                    <dd className="m-0 whitespace-pre-line">{b.target || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold tracking-wide text-muted uppercase">Why us</dt>
                    <dd className="m-0">
                      <ol className="m-0 list-decimal pl-5">
                        {b.differentiators.filter(Boolean).map((d) => (
                          <li key={d}>{d}</li>
                        ))}
                      </ol>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold tracking-wide text-muted uppercase">Proven process</dt>
                    <dd className="m-0 whitespace-pre-line">{b.process || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold tracking-wide text-muted uppercase">Our guarantee</dt>
                    <dd className="m-0 whitespace-pre-line">{b.guarantee || "—"}</dd>
                  </div>
                </dl>
              </Card>
            ))}
          </div>
        </section>
      )}

      <Flywheels flywheels={ref.flywheels} set={edit ? (flywheels) => setRef({ flywheels }) : undefined} />
      <SwottView swott={ref.swott} set={edit ? (swott) => setRef({ swott }) : undefined} />
      <People people={ref.people} date={ref.peopleDate} note={ref.peopleNote} set={edit ? setRef : undefined} />
    </div>
  );
}

function Flywheels({ flywheels, set }: { flywheels: Flywheel[]; set?: (f: Flywheel[]) => void }) {
  if (!flywheels.length && !set) return null;
  const upd = (id: string, patch: Partial<Flywheel>) => set?.(flywheels.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  return (
    <section aria-label="Brand flywheels" className="flex flex-col gap-2">
      <h3 className="m-0 text-base font-bold">Brand flywheels</h3>
      {flywheels.map((f) => (
        <Card key={f.id} className="flex flex-col gap-3" aria-label={`${f.brand} flywheel`} data-testid="flywheel">
          {set ? (
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-48">
                <Field label="Brand">
                  <input className={smallInput} value={f.brand} onChange={(e) => upd(f.id, { brand: e.target.value })} />
                </Field>
              </div>
              <div className="min-w-[200px] flex-1">
                <Field label="Title">
                  <input className={smallInput} value={f.title} onChange={(e) => upd(f.id, { title: e.target.value })} />
                </Field>
              </div>
              <ItemTools label={`${f.brand || "this"} flywheel`} onDelete={() => set(flywheels.filter((x) => x.id !== f.id))} />
            </div>
          ) : (
            <div>
              <h4 className="m-0 text-lg font-bold">{f.brand}</h4>
              {f.title && <p className="m-0 text-sm text-muted">{f.title}</p>}
            </div>
          )}
          <ol className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4">
            {f.stages.map((st, i) => (
              <li key={i} className="flex flex-col gap-1.5 rounded-2xl bg-white/50 p-3 ring-1 ring-line/50">
                {set ? (
                  <>
                    <div className="flex items-center gap-2">
                      <input className={cx(smallInput, "flex-1")} aria-label={`Stage ${i + 1} of ${f.brand}`} value={st.name} onChange={(e) => upd(f.id, { stages: f.stages.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                      <button type="button" className="min-h-11 px-2 text-xs font-semibold text-red-700" aria-label={`Remove stage ${st.name || i + 1}`} onClick={() => upd(f.id, { stages: f.stages.filter((_, j) => j !== i) })}>
                        ✕
                      </button>
                    </div>
                    <textarea className={cx(smallInput, "min-h-20 py-2")} aria-label={`Drivers of ${st.name || `stage ${i + 1}`}, one per line`} value={st.drivers.join("\n")} onChange={(e) => upd(f.id, { stages: f.stages.map((x, j) => (j === i ? { ...x, drivers: e.target.value.split("\n") } : x)) })} />
                  </>
                ) : (
                  <>
                    <b className="text-sm">
                      <span className="mr-1.5 text-bronze-deep">{i + 1}</span>
                      {st.name}
                    </b>
                    <ul className="m-0 list-disc pl-5 text-xs">
                      {st.drivers.filter(Boolean).map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </>
                )}
              </li>
            ))}
          </ol>
          {set && (
            <div>
              <Button variant="outline" onClick={() => upd(f.id, { stages: [...f.stages, { name: "", drivers: [] }] })}>
                Add a stage
              </Button>
            </div>
          )}
        </Card>
      ))}
      {set && (
        <div>
          <Button variant="outline" onClick={() => set([...flywheels, { id: newId("f"), brand: "", title: "", stages: [] }])}>
            Add a flywheel
          </Button>
        </div>
      )}
    </section>
  );
}

function SwottView({ swott, set }: { swott: Swott; set?: (s: Swott) => void }) {
  const any = SWOTT.some((k) => swott[k.key].length) || swott.subtitle || swott.date;
  if (!any && !set) return null;
  return (
    <section aria-label="S.W.O.T.T." className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-base font-bold">S.W.O.T.T.</h3>
        {!set && (swott.subtitle || swott.date) && <span className="text-xs text-muted">{[swott.subtitle, swott.date && fmtDate(swott.date)].filter(Boolean).join(" · ")}</span>}
      </div>
      {set && (
        <div className="flex flex-wrap gap-3">
          <div className="w-44">
            <Field label="Date">
              <input className={smallInput} value={swott.date} onChange={(e) => set({ ...swott, date: e.target.value })} />
            </Field>
          </div>
          <div className="min-w-[220px] flex-1">
            <Field label="Subtitle">
              <input className={smallInput} value={swott.subtitle} onChange={(e) => set({ ...swott, subtitle: e.target.value })} />
            </Field>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {SWOTT.map((k) => (
          <Card key={k.key} className="flex flex-col gap-1.5" aria-label={k.title} data-testid="swott">
            <h4 className="m-0 text-xs font-bold tracking-[0.12em] text-bronze-deep uppercase">{k.title}</h4>
            {set ? (
              <textarea className={cx(smallInput, "min-h-28 py-2")} aria-label={`${k.title}, one per line`} value={swott[k.key].join("\n")} onChange={(e) => set({ ...swott, [k.key]: e.target.value.split("\n") })} />
            ) : swott[k.key].length ? (
              <ul className="m-0 list-disc pl-5 text-sm">
                {swott[k.key].map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted">—</p>
            )}
          </Card>
        ))}
      </div>
    </section>
  );
}

const SCORE_COLS: { key: keyof Pick<KeyPerson, "cv" | "perf" | "pot" | "ra">; title: string }[] = [
  { key: "cv", title: "Core values" },
  { key: "perf", title: "Performance" },
  { key: "pot", title: "Potential" },
  { key: "ra", title: "Role alignment" },
];
const BAND = ["Low", "Mid", "High"];

function People({ people, date, note, set }: { people: KeyPerson[]; date: string; note: string; set?: (p: Partial<TrackerV2["plan"]["reference"]>) => void }) {
  if (!people.length && !set) return null;
  const upd = (id: string, patch: Partial<KeyPerson>) => set?.({ people: people.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const toN = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));
  return (
    <section aria-label="Key people" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-base font-bold">Key people: team assessment</h3>
        {!set && date && <span className="text-xs text-muted">{fmtDate(date)}</span>}
      </div>
      {!set && note && <p className="m-0 text-sm whitespace-pre-line">{note}</p>}
      {set && (
        <div className="flex flex-wrap gap-3">
          <div className="w-44">
            <Field label="Assessed on">
              <input className={smallInput} value={date} onChange={(e) => set({ peopleDate: e.target.value })} />
            </Field>
          </div>
          <div className="min-w-[220px] flex-1">
            <Field label="Note">
              <input className={smallInput} value={note} onChange={(e) => set({ peopleNote: e.target.value })} />
            </Field>
          </div>
        </div>
      )}
      <ScrollCard label="Key people">
        <table className={cx(tableClass, TIGHT, "min-w-[640px]")} aria-label="Key people scores">
          <thead>
            <tr>
              <th scope="col">Person</th>
              {SCORE_COLS.map((c) => (
                <th key={c.key} scope="col" className={numClass}>
                  {c.title}
                </th>
              ))}
              <th scope="col">Note</th>
              {set && (
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id} data-testid="person">
                <th scope="row" className="text-left font-semibold">
                  {set ? <input className={cx(smallInput, "w-40")} aria-label="Name" value={p.name} onChange={(e) => upd(p.id, { name: e.target.value })} /> : p.name}
                </th>
                {SCORE_COLS.map((c) => (
                  <td key={c.key} className={numClass}>
                    {set ? <input className={cx(smallInput, "w-16 text-right")} inputMode="numeric" aria-label={`${c.title} of ${p.name || "this person"}`} value={p[c.key] ?? ""} onChange={(e) => upd(p.id, { [c.key]: toN(e.target.value) })} /> : (p[c.key] ?? "—")}
                  </td>
                ))}
                <td className="min-w-[160px] text-sm">{set ? <input className={smallInput} aria-label={`Note on ${p.name || "this person"}`} value={p.note} onChange={(e) => upd(p.id, { note: e.target.value })} /> : p.note}</td>
                {set && (
                  <td>
                    <ItemTools label={p.name || "this person"} onDelete={() => set({ people: people.filter((x) => x.id !== p.id) })} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollCard>
      {set && (
        <div>
          <Button variant="outline" onClick={() => set({ people: [...people, { id: newId("k"), name: "", cv: null, perf: null, pot: null, ra: null, note: "" }] })}>
            Add a person
          </Button>
        </div>
      )}
      {!set && people.some((p) => p.perf !== null && p.pot !== null) && <PotentialGrid people={people} />}
    </section>
  );
}

/** Evaluating potential: performance across, potential up (Low / Mid / High), each person in their box. */
function PotentialGrid({ people }: { people: KeyPerson[] }) {
  const cells = [2, 1, 0].flatMap((pot) => [0, 1, 2].map((perf) => ({ pot, perf, names: people.filter((p) => band(p.pot) === pot && band(p.perf) === perf).map((p) => p.name) })));
  return (
    <Card className="flex flex-col gap-2" aria-label="Evaluating potential">
      <h4 className="m-0 text-sm font-bold">Evaluating potential</h4>
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <div className="flex items-center text-[11px] font-bold tracking-wide text-muted uppercase [writing-mode:vertical-rl] rotate-180">Potential →</div>
        <div>
          <div className="grid grid-cols-3 gap-1.5" role="table" aria-label="Potential by performance">
            {cells.map((c) => (
              <div key={`${c.pot}-${c.perf}`} role="cell" aria-label={`Potential ${BAND[c.pot]}, performance ${BAND[c.perf]}: ${c.names.join(", ") || "nobody"}`} className={cx("min-h-16 rounded-xl p-2 text-xs ring-1 ring-line/50", c.pot + c.perf >= 3 ? "bg-ok/60" : c.pot + c.perf <= 1 ? "bg-warn/40" : "bg-white/50")} data-testid="grid-cell">
                {c.names.map((n) => (
                  <span key={n} className="block font-semibold">
                    {n}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <div className="mt-1 text-center text-[11px] font-bold tracking-wide text-muted uppercase">Performance →</div>
        </div>
      </div>
      <p className="m-0 text-xs text-muted">Scores 1 (low) to 3 (high). Core values and role alignment are in the table above.</p>
    </Card>
  );
}

