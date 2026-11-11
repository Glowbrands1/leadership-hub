"use client";

import { Button, Card, EmptyState, Field, cx, numClass, tableClass } from "@/components/ui";
import { LOOK_LABEL, LOOK_STATUSES, fmtDate, fmtLike, glideRow, glideYears, newId, pctOf, type LookStatus, type LooksLike, type PlanMeasurable, type TrackerV2 } from "@/lib/tracker/v2";
import { Bar, ItemTools, ScrollCard, StatusChip, StatusField, TIGHT, smallInput, type EditFn } from "../parts";

const VERDICT_TONE = { on: "bg-ok text-[#111111]", ahead: "bg-ok text-[#111111]", behind: "bg-warn text-warn-ink", ytd: "bg-cream text-muted ring-1 ring-line", none: "" } as const;

function swap<T>(xs: T[], i: number, j: number): T[] {
  const out = [...xs];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** The 3-year picture: revenue by the future date, its measurables, the glide path to them, and what it looks like. */
export function ThreeYear({ doc, edit, today }: { doc: TrackerV2; edit?: EditFn; today: string }) {
  const ty = doc.plan.threeyear;
  const currentYear = doc.settings.year ?? Number(today.slice(0, 4));
  const { years } = glideYears(ty.futureDate, currentYear);
  const setTy = (patch: Partial<TrackerV2["plan"]["threeyear"]>) => edit?.((d) => ({ ...d, plan: { ...d.plan, threeyear: { ...d.plan.threeyear, ...patch } } }));
  const setM = (id: string, patch: Partial<PlanMeasurable>) => setTy({ measurables: ty.measurables.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  const setL = (id: string, patch: Partial<LooksLike>) => setTy({ looksLike: ty.looksLike.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  const empty = !ty.revenue && !ty.futureDate && !ty.measurables.length && !ty.looksLike.length && !ty.notes;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="m-0 text-xl font-bold">3-year plan</h2>
        {!edit && (ty.revenue || ty.futureDate) && (
          <p className="m-0 text-base" data-testid="three-year-statement">
            {ty.revenue && <b>{ty.revenue}</b>}
            {ty.futureDate && <span className="text-muted">{`${ty.revenue ? " by " : "By "}${ty.futureDate}`}</span>}
          </p>
        )}
        {!edit && ty.notes && <p className="m-0 mt-1 text-sm whitespace-pre-line">{ty.notes}</p>}
      </div>
      {empty && !edit && (
        <EmptyState>
          <b className="text-ink">No 3-year plan yet.</b> {"An admin adds it with Edit, or with the Quarterly Tracker import."}
        </EmptyState>
      )}
      {edit && (
        <Card className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label="3-year picture">
          <Field label="Revenue">
            <input className={smallInput} placeholder="e.g. $30M" value={ty.revenue} onChange={(e) => setTy({ revenue: e.target.value })} />
          </Field>
          <Field label="Future date">
            <input className={smallInput} placeholder="e.g. Dec 31, 2028" value={ty.futureDate} onChange={(e) => setTy({ futureDate: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Notes">
              <textarea className={cx(smallInput, "min-h-14 py-2")} value={ty.notes} onChange={(e) => setTy({ notes: e.target.value })} />
            </Field>
          </div>
        </Card>
      )}

      {/* Measurables (the app's measurableTable). */}
      {edit ? (
        <>
          <h3 className="m-0 text-base font-bold">Measurables</h3>
          {ty.measurables.map((m, i) => (
            <Card key={m.id} className="flex flex-wrap items-end gap-3" aria-label={`Edit ${m.label || "new measurable"}`} data-testid="plan-measurable-edit">
              <div className="min-w-[200px] flex-[2]">
                <Field label="Measurable">
                  <input className={smallInput} value={m.label} onChange={(e) => setM(m.id, { label: e.target.value })} />
                </Field>
              </div>
              {(["baseline", "target", "actual"] as const).map((k) => (
                <div key={k} className="w-32">
                  <Field label={k === "baseline" ? "Baseline" : k === "target" ? "Target" : "Actual"}>
                    <input className={smallInput} aria-label={`${m.label || "Measurable"}: ${k}`} value={m[k]} onChange={(e) => setM(m.id, { [k]: e.target.value })} />
                  </Field>
                </div>
              ))}
              <div className="w-40">
                <Field label="As of">
                  <input className={smallInput} type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(m.asOf) ? m.asOf : ""} onChange={(e) => setM(m.id, { asOf: e.target.value })} />
                </Field>
              </div>
              <ItemTools
                label={m.label || "this measurable"}
                onUp={i > 0 ? () => setTy({ measurables: swap(ty.measurables, i, i - 1) }) : undefined}
                onDown={i < ty.measurables.length - 1 ? () => setTy({ measurables: swap(ty.measurables, i, i + 1) }) : undefined}
                onDelete={() => setTy({ measurables: ty.measurables.filter((x) => x.id !== m.id) })}
              />
            </Card>
          ))}
          <div>
            <Button variant="outline" onClick={() => setTy({ measurables: [...ty.measurables, { id: newId("t"), label: "", baseline: "", target: "", actual: "", asOf: "" }] })}>
              Add a measurable
            </Button>
          </div>
        </>
      ) : (
        ty.measurables.length > 0 && (
          <>
            <ScrollCard label="3-year measurables">
              <table className={cx(tableClass, TIGHT, "min-w-[560px]")} aria-label="3-year measurables">
                <thead>
                  <tr>
                    <th scope="col">Measurable</th>
                    <th scope="col" className={numClass}>Target</th>
                    <th scope="col" className={numClass}>Latest</th>
                    <th scope="col" className={numClass}>As of</th>
                  </tr>
                </thead>
                <tbody>
                  {ty.measurables.map((m) => {
                    const p = pctOf(m.actual, m.target);
                    return (
                      <tr key={m.id} data-testid="plan-measurable">
                        <th scope="row" className="min-w-[180px] text-left font-semibold">
                          {m.label}
                          <Bar pct={p} />
                        </th>
                        <td className={cx(numClass, "font-bold whitespace-nowrap")}>{m.target || "—"}</td>
                        <td className={cx(numClass, "whitespace-nowrap")}>
                          {m.actual || "—"}
                          {p !== null && <span className="ml-1 text-muted">{`(${p}%)`}</span>}
                        </td>
                        <td className={cx(numClass, "whitespace-nowrap")}>{m.asOf ? fmtDate(m.asOf) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollCard>

            <h3 className="m-0 text-base font-bold">Glide path</h3>
            <ScrollCard label="Glide path">
              <table className={cx(tableClass, TIGHT, "min-w-[720px]")} aria-label="Glide path">
                <thead>
                  <tr>
                    <th scope="col">Measurable</th>
                    <th scope="col">Where we are</th>
                    <th scope="col" className={numClass}>Baseline</th>
                    {years.map((y) => (
                      <th key={y} scope="col" className={cx(numClass, y === currentYear && "bg-sunny/70")} aria-current={y === currentYear ? "true" : undefined}>
                        {y}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ty.measurables.map((m) => {
                    const g = glideRow(m, ty.futureDate, currentYear);
                    return (
                      <tr key={m.id} data-testid="glide-row">
                        <th scope="row" className="min-w-[160px] text-left font-semibold">
                          {m.label}
                        </th>
                        <td>{g.verdict ? <span className={cx("inline-flex rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap", VERDICT_TONE[g.kind])}>{g.verdict}</span> : <span className="text-xs text-muted">—</span>}</td>
                        <td className={cx(numClass, "whitespace-nowrap")}>{m.baseline || "—"}</td>
                        {years.map((y) => {
                          const w = g.waypoints.find((x) => x.year === y);
                          return (
                            <td key={y} className={cx(numClass, "whitespace-nowrap", y === currentYear && "bg-sunny/40")}>
                              {w ? fmtLike(w.value, m.target) : "—"}
                              {y === currentYear && m.actual && <span className="block text-[11px] text-muted">{`now ${m.actual}`}</span>}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="m-0 px-4 pb-3 text-xs text-muted">{`A straight line from each baseline to its ${years[2]} target, one step a year. This year's column shows the waypoint and the latest reading; within 2% is on the path, and a year-to-date reading is judged at year end.`}</p>
            </ScrollCard>
          </>
        )
      )}

      {/* What does it look like? */}
      {(ty.looksLike.length > 0 || edit) && (
        <>
          <h3 className="m-0 text-base font-bold">What does it look like?</h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {ty.looksLike.map((l, i) => (
              <li key={l.id} data-testid="looks-like">
                <Card className="flex flex-wrap items-center gap-3 py-3">
                  {edit ? (
                    <>
                      {/* Not started / In motion / In place use the same chip tones as hold / on / done. */}
                      <StatusField status={l.status} onChange={(s) => setL(l.id, { status: s as LookStatus })} label={`Status of ${l.text || "this statement"}`} options={LOOK_STATUSES} names={LOOK_LABEL} />
                      <input className={cx(smallInput, "min-w-[220px] flex-1")} aria-label="Statement" value={l.text} onChange={(e) => setL(l.id, { text: e.target.value })} />
                      <ItemTools
                        label={l.text || "this statement"}
                        onUp={i > 0 ? () => setTy({ looksLike: swap(ty.looksLike, i, i - 1) }) : undefined}
                        onDown={i < ty.looksLike.length - 1 ? () => setTy({ looksLike: swap(ty.looksLike, i, i + 1) }) : undefined}
                        onDelete={() => setTy({ looksLike: ty.looksLike.filter((x) => x.id !== l.id) })}
                      />
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 text-sm">{l.text}</span>
                      <StatusChip status={l.status} label={LOOK_LABEL[l.status]} />
                    </>
                  )}
                </Card>
              </li>
            ))}
          </ul>
          {edit && (
            <div>
              <Button variant="outline" onClick={() => setTy({ looksLike: [...ty.looksLike, { id: newId("l"), text: "", status: "hold" }] })}>
                Add a statement
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
