"use client";

import Link from "next/link";
import { Button, Card, EmptyState, Field, cx, numClass, tableClass } from "@/components/ui";
import type { Vto } from "@/lib/meetings/types";
import { fmtDate, newId, type Flywheel, type KeyPerson, type Swott, type TrackerV2 } from "@/lib/tracker/v2";
import { ItemTools, NumInput, ScrollCard, TIGHT, smallInput, type EditFn } from "../parts";
import { FlywheelDonut, NineBoxChart, TeamAssessmentChart, segmentColors, segmentText } from "./charts";

type Tab = "overview" | "rocks" | "goals" | "plan" | "issues" | "health" | "reference";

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

      <section aria-labelledby="supporting-title" className="flex flex-col gap-2">
        <h2 id="supporting-title" className="m-0 mt-2 text-xl font-bold">
          Flywheels, SWOTT &amp; key people
        </h2>
        <p className="m-0 max-w-[75ch] text-sm text-muted">The supporting pieces we come back to once or twice a year: how each brand&apos;s flywheel turns, the January SWOTT, and where key people sit on the LR grids.</p>
        <nav aria-label="Jump to" className="flex flex-wrap gap-2">
          {[
            ["#flywheels", "Flywheels"],
            ["#swott", "SWOTT"],
            ["#key-people", "Key people"],
          ].map(([href, label]) => (
            <a key={href} href={href} className="inline-flex min-h-11 items-center rounded-full bg-white/70 px-4 text-[13px] font-semibold ring-1 ring-line/70 hover:ring-bronze-deep">
              {label}
            </a>
          ))}
        </nav>
      </section>
      <Flywheels flywheels={ref.flywheels} set={edit ? (flywheels) => setRef({ flywheels }) : undefined} />
      <SwottView swott={ref.swott} set={edit ? (swott) => setRef({ swott }) : undefined} />
      <People people={ref.people} date={ref.peopleDate} note={ref.peopleNote} set={edit ? setRef : undefined} />
    </div>
  );
}

const NOTHING = <p className="m-0 text-sm text-muted">Nothing here yet.</p>;

function Flywheels({ flywheels, set }: { flywheels: Flywheel[]; set?: (f: Flywheel[]) => void }) {
  const upd = (id: string, patch: Partial<Flywheel>) => set?.(flywheels.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  return (
    <section id="flywheels" aria-labelledby="flywheels-title" className="flex scroll-mt-4 flex-col gap-2">
      <div>
        <h3 id="flywheels-title" className="m-0 text-base font-bold">
          Brand flywheels
        </h3>
        <p className="m-0 text-xs text-muted">What turns the wheel, and what feeds each stage</p>
      </div>
      {!flywheels.length && !set && NOTHING}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {flywheels.map((f, fi) => (
          <Card key={f.id} className="flex flex-col gap-3" aria-label={`${f.brand} flywheel`} data-testid="flywheel">
            {set ? (
              <>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-44">
                    <Field label="Brand">
                      <input className={smallInput} value={f.brand} onChange={(e) => upd(f.id, { brand: e.target.value })} />
                    </Field>
                  </div>
                  <div className="min-w-[180px] flex-1">
                    <Field label="Title">
                      <input className={smallInput} value={f.title} onChange={(e) => upd(f.id, { title: e.target.value })} />
                    </Field>
                  </div>
                  <ItemTools label={`${f.brand || "this"} flywheel`} onDelete={() => set(flywheels.filter((x) => x.id !== f.id))} />
                </div>
                <ol className="m-0 flex list-none flex-col gap-2 p-0">
                  {f.stages.map((st, i) => (
                    <li key={i} className="flex flex-col gap-1.5 rounded-2xl bg-white/50 p-3 ring-1 ring-line/50">
                      <div className="flex items-center gap-2">
                        <input className={cx(smallInput, "flex-1")} aria-label={`Stage ${i + 1} of ${f.brand}`} value={st.name} onChange={(e) => upd(f.id, { stages: f.stages.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                        <button type="button" className="min-h-11 px-2 text-xs font-semibold text-red-700" aria-label={`Remove stage ${st.name || i + 1}`} onClick={() => upd(f.id, { stages: f.stages.filter((_, j) => j !== i) })}>
                          ✕
                        </button>
                      </div>
                      <textarea className={cx(smallInput, "min-h-16 py-2")} aria-label={`Drivers of ${st.name || `stage ${i + 1}`}, one per line`} value={st.drivers.join("\n")} onChange={(e) => upd(f.id, { stages: f.stages.map((x, j) => (j === i ? { ...x, drivers: e.target.value.split("\n") } : x)) })} />
                    </li>
                  ))}
                </ol>
                <div>
                  <Button variant="outline" onClick={() => upd(f.id, { stages: [...f.stages, { name: "", drivers: [] }] })}>
                    Add a stage
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div>
                  <div className="text-[11px] font-bold tracking-[0.12em] text-bronze-deep uppercase">Flywheel</div>
                  <h4 className="m-0 text-lg font-bold">{f.title || f.brand}</h4>
                </div>
                <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[minmax(160px,220px)_1fr]">
                  <div className="mx-auto w-full max-w-[220px]">
                    <FlywheelDonut stages={f.stages.length} brand={f.brand} brandIndex={fi} />
                  </div>
                  <ol className="m-0 flex list-none flex-col gap-2 p-0">
                    {f.stages.map((st, i) => {
                      const color = segmentColors(f.stages.length, fi)[i];
                      return (
                        <li key={i} className="flex items-start gap-2.5" data-testid="flywheel-stage">
                          <span aria-hidden className="inline-flex size-6 flex-none items-center justify-center rounded-full text-xs font-bold" style={{ background: color, color: segmentText(color) }}>
                            {i + 1}
                          </span>
                          <span className="min-w-0 text-sm">
                            <b className="block">{st.name}</b>
                            {st.drivers.filter(Boolean).length > 0 && <span className="text-xs text-muted">{st.drivers.filter(Boolean).join(" · ")}</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              </>
            )}
          </Card>
        ))}
      </div>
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

const QUADRANTS: { key: "strengths" | "weaknesses" | "opportunities" | "threats"; title: string; tint: string }[] = [
  { key: "strengths", title: "Strengths", tint: "bg-[#e1f1e4]/70" },
  { key: "weaknesses", title: "Weaknesses", tint: "bg-[#f3d4d4]/60" },
  { key: "opportunities", title: "Opportunities", tint: "bg-sunny/80" },
  { key: "threats", title: "Threats", tint: "bg-cream" },
];

function SwottView({ swott, set }: { swott: Swott; set?: (s: Swott) => void }) {
  const trends = swott.trends.filter(Boolean);
  const any = QUADRANTS.some((k) => swott[k.key].filter(Boolean).length) || trends.length > 0;
  return (
    <section id="swott" aria-labelledby="swott-title" className="flex scroll-mt-4 flex-col gap-2">
      <div>
        <h3 id="swott-title" className="m-0 text-base font-bold">
          {`S.W.O.T.T.${swott.date && !set ? ` · ${fmtDate(swott.date)}` : ""}`}
        </h3>
        {swott.subtitle && !set && <p className="m-0 text-xs text-muted">{swott.subtitle}</p>}
      </div>
      {!any && !set && NOTHING}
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
      {(any || set) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {QUADRANTS.map((k) => (
            <div key={k.key} role="region" aria-label={k.title} className={cx("flex flex-col gap-1.5 rounded-2xl p-4 ring-1 ring-line/50", k.tint)} data-testid="swott">
              <h4 className="m-0 text-xs font-bold tracking-[0.12em] text-bronze-deep uppercase">{k.title}</h4>
              {set ? (
                <textarea className={cx(smallInput, "min-h-24 py-2")} aria-label={`${k.title}, one per line`} value={swott[k.key].join("\n")} onChange={(e) => set({ ...swott, [k.key]: e.target.value.split("\n") })} />
              ) : swott[k.key].filter(Boolean).length ? (
                <ul className="m-0 list-disc pl-5 text-sm">
                  {swott[k.key].filter(Boolean).map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-sm text-muted">—</p>
              )}
            </div>
          ))}
        </div>
      )}
      {set ? (
        <Field label="Industry trends for the year ahead (one per line)">
          <textarea className={cx(smallInput, "min-h-20 py-2")} aria-label="Trends, one per line" value={swott.trends.join("\n")} onChange={(e) => set({ ...swott, trends: e.target.value.split("\n") })} />
        </Field>
      ) : (
        trends.length > 0 && (
          <Card className="flex flex-col gap-2" aria-label="Industry trends for the year ahead">
            <h4 className="m-0 text-sm font-bold">Industry trends for the year ahead</h4>
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {trends.map((t) => (
                <li key={t} className="rounded-full bg-sunny px-3 py-1 text-xs font-semibold ring-1 ring-line/60" data-testid="trend-chip">
                  {t}
                </li>
              ))}
            </ul>
          </Card>
        )
      )}
    </section>
  );
}

const SCORE_COLS: { key: keyof Pick<KeyPerson, "cv" | "ra" | "perf" | "pot">; title: string }[] = [
  { key: "cv", title: "Core values" },
  { key: "ra", title: "Role accountability" },
  { key: "perf", title: "Performance / fit" },
  { key: "pot", title: "Potential" },
];

function People({ people, date, note, set }: { people: KeyPerson[]; date: string; note: string; set?: (p: Partial<TrackerV2["plan"]["reference"]>) => void }) {
  const upd = (id: string, patch: Partial<KeyPerson>) => set?.({ people: people.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  return (
    <section id="key-people" aria-labelledby="key-people-title" className="flex scroll-mt-4 flex-col gap-2">
      <div>
        <h3 id="key-people-title" className="m-0 text-base font-bold">
          {`Key people${date && !set ? ` · ${fmtDate(date)}` : ""}`}
        </h3>
        {note && !set && <p className="m-0 text-xs whitespace-pre-line text-muted">{note}</p>}
      </div>
      {!people.length && !set && NOTHING}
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
      {!set && people.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="flex flex-col gap-2" aria-label="Team assessment">
            <h4 className="m-0 text-sm font-bold">Team assessment</h4>
            <p className="m-0 text-xs text-muted">Core values rating against role accountability, 1-10. Hover a dot for the numbers.</p>
            <TeamAssessmentChart people={people} />
          </Card>
          <Card className="flex flex-col gap-2" aria-label="Evaluating potential">
            <h4 className="m-0 text-sm font-bold">Evaluating potential</h4>
            <p className="m-0 text-xs text-muted">Potential against overall performance and fit. Placements are from the January session; edit if a dot is in the wrong square.</p>
            <NineBoxChart people={people} />
          </Card>
        </div>
      )}
      {(people.length > 0 || set) && (
        <ScrollCard label="Key people">
          <table className={cx(tableClass, TIGHT, "min-w-[680px]")} aria-label="Key people scores">
            <thead>
              <tr>
                <th scope="col">Name</th>
                {SCORE_COLS.map((c) => (
                  <th key={c.key} scope="col" className={numClass}>
                    {c.title}
                  </th>
                ))}
                <th scope="col">Notes</th>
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
                      {set ? <NumInput className={cx(smallInput, "w-20 text-right")} aria-label={`${c.title} of ${p.name || "this person"}`} value={p[c.key]} onChange={(v) => upd(p.id, { [c.key]: v === null ? null : Math.min(10, Math.max(1, v)) })} /> : (p[c.key] ?? "-")}
                    </td>
                  ))}
                  <td className="min-w-[160px] text-xs text-muted">{set ? <input className={smallInput} aria-label={`Note on ${p.name || "this person"}`} value={p.note} onChange={(e) => upd(p.id, { note: e.target.value })} /> : p.note}</td>
                  {set && (
                    <td>
                      <ItemTools label={p.name || "this person"} onDelete={() => set({ people: people.filter((x) => x.id !== p.id) })} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {set && <p className="m-0 px-4 pb-3 text-xs text-muted">Scores are 1 to 10; decimals are fine (e.g. 7.5).</p>}
        </ScrollCard>
      )}
      {set && (
        <div>
          <Button variant="outline" onClick={() => set({ people: [...people, { id: newId("k"), name: "", cv: null, perf: null, pot: null, ra: null, note: "" }] })}>
            Add a person
          </Button>
        </div>
      )}
    </section>
  );
}
