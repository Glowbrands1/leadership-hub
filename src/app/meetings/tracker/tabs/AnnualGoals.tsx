"use client";

import { Button, Card, EmptyState, Field, cx, inputClass, numClass, tableClass } from "@/components/ui";
import { QKEYS, STATUSES, STATUS_LABEL, defaultYear, latestQ, newId, paceOf, pctOf, type QKey, type Status, type TGoal, type TrackerV2, type TYear, type YearMeasurable } from "@/lib/tracker/v2";
import { Bar, ItemTools, ScrollCard, StatusChip, StatusField, TIGHT, smallInput, type EditFn } from "../parts";

const PACE_TONE = { ahead: "bg-ok text-[#111111]", on: "bg-ok text-[#111111]", behind: "bg-warn text-warn-ink" } as const;

/** Every year the tracker knows (its years, the goals' years, the default), newest first. */
export function yearList(doc: TrackerV2, today: string): number[] {
  return [...new Set([...doc.years.map((y) => y.year), ...doc.goals.map((g) => g.year).filter((y): y is number => y !== null), defaultYear(doc, today)])].sort((a, b) => b - a);
}

/** One year: its measurables by quarter (% of goal and pace) and its numbered goals with quarterly check-ins. */
export function AnnualGoals({ doc, edit, today, year, setYear }: { doc: TrackerV2; edit?: EditFn; today: string; year: number; setYear: (y: number) => void }) {
  const years = yearList(doc, today);
  const y = doc.years.find((x) => x.year === year);
  const goals = doc.goals.filter((g) => g.year === year).sort((a, b) => (a.num ?? 999) - (b.num ?? 999));
  const curN = doc.settings.currentQuarter.startsWith(`${year}-Q`) ? doc.settings.currentQuarter.slice(6) : "";
  /** Changes this year's record, creating it on first edit. */
  const setYearRec = (f: (y: TYear) => TYear) =>
    edit?.((d) => {
      const has = d.years.some((x) => x.year === year);
      const base: TYear = has ? d.years.find((x) => x.year === year)! : { year, futureDate: "", revenue: "", notes: "", measurables: [] };
      const next = f(base);
      return { ...d, years: (has ? d.years.map((x) => (x.year === year ? next : x)) : [...d.years, next]).sort((a, b) => a.year - b.year) };
    });
  const setM = (id: string, patch: Partial<YearMeasurable>) => setYearRec((yr) => ({ ...yr, measurables: yr.measurables.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
  const setGoal = (id: string, patch: Partial<TGoal>) => edit?.((d) => ({ ...d, goals: d.goals.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold">{`${year} measurables`}</h2>
          {(y?.revenue || y?.notes) && !edit && (
            <p className="m-0 text-sm text-muted">
              {y.revenue && <b className="text-ink">{y.revenue}</b>}
              {y.revenue && y.notes ? " · " : ""}
              {y.notes}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[13px] font-semibold text-muted">
            Year
            <select className={cx(inputClass, "min-h-11 w-auto")} value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {years.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </label>
          {edit && (
            <Button variant="outline" onClick={() => setYear(Math.max(...years) + 1)}>
              Next year
            </Button>
          )}
        </div>
      </div>

      {edit && (
        <Card className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label={`${year} details`}>
          <Field label="Revenue goal">
            <input className={smallInput} placeholder="e.g. $12M" value={y?.revenue ?? ""} onChange={(e) => setYearRec((yr) => ({ ...yr, revenue: e.target.value }))} />
          </Field>
          <Field label="Future date">
            <input className={smallInput} value={y?.futureDate ?? ""} onChange={(e) => setYearRec((yr) => ({ ...yr, futureDate: e.target.value }))} />
          </Field>
          <Field label="Notes">
            <input className={smallInput} value={y?.notes ?? ""} onChange={(e) => setYearRec((yr) => ({ ...yr, notes: e.target.value }))} />
          </Field>
        </Card>
      )}

      {edit ? (
        <>
          {(y?.measurables ?? []).map((m, i, all) => (
            <Card key={m.id} className="flex flex-col gap-3" aria-label={`Edit ${m.label || "new measurable"}`} data-testid="year-measurable-edit">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[220px] flex-[2]">
                  <Field label="Measurable">
                    <input className={smallInput} value={m.label} onChange={(e) => setM(m.id, { label: e.target.value })} />
                  </Field>
                </div>
                <div className="w-32">
                  <Field label="Baseline">
                    <input className={smallInput} value={m.baseline} onChange={(e) => setM(m.id, { baseline: e.target.value })} />
                  </Field>
                </div>
                <div className="w-32">
                  <Field label="Goal">
                    <input className={smallInput} value={m.target} onChange={(e) => setM(m.id, { target: e.target.value })} />
                  </Field>
                </div>
                <ItemTools
                  label={m.label || "this measurable"}
                  onUp={i > 0 ? () => setYearRec((yr) => ({ ...yr, measurables: swap(yr.measurables, i, i - 1) })) : undefined}
                  onDown={i < all.length - 1 ? () => setYearRec((yr) => ({ ...yr, measurables: swap(yr.measurables, i, i + 1) })) : undefined}
                  onDelete={() => setYearRec((yr) => ({ ...yr, measurables: yr.measurables.filter((x) => x.id !== m.id) }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {QKEYS.map((k) => (
                  <Field key={k} label={`Q${k}`}>
                    <input className={smallInput} aria-label={`${m.label || "Measurable"}: Q${k}`} value={m.q[k]} onChange={(e) => setM(m.id, { q: { ...m.q, [k]: e.target.value } as Record<QKey, string> })} />
                  </Field>
                ))}
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-40">
                  <Field label="Supports goal #">
                    <input className={smallInput} inputMode="numeric" value={m.goal ?? ""} onChange={(e) => setM(m.id, { goal: /^\d+$/.test(e.target.value) ? Number(e.target.value) : null })} />
                  </Field>
                </div>
                <div className="min-w-[220px] flex-1">
                  <Field label="Note">
                    <input className={smallInput} value={m.note} onChange={(e) => setM(m.id, { note: e.target.value })} />
                  </Field>
                </div>
              </div>
            </Card>
          ))}
          <div>
            <Button variant="outline" onClick={() => setYearRec((yr) => ({ ...yr, measurables: [...yr.measurables, { id: newId("m"), label: "", baseline: "", target: "", q: { "1": "", "2": "", "3": "", "4": "" }, goal: null, note: "" }] }))}>
              Add a measurable
            </Button>
            <p className="m-0 mt-1 text-xs text-muted">Type figures as you want them shown (&ldquo;$1.2M&rdquo;, &ldquo;1,234&rdquo;, &ldquo;$987,654 YTD&rdquo;). A measurable with no name is left out when you save.</p>
          </div>
        </>
      ) : y?.measurables.length ? (
        <ScrollCard label={`${year} measurables`}>
          <table className={cx(tableClass, TIGHT, "min-w-[860px]")} aria-label={`${year} measurables by quarter`}>
            <thead>
              <tr>
                <th scope="col">Measurable</th>
                <th scope="col" className={numClass}>Baseline</th>
                {QKEYS.map((k) => (
                  <th key={k} scope="col" className={cx(numClass, k === curN && "bg-sunny/70")} aria-current={k === curN ? "true" : undefined}>
                    {`Q${k}`}
                  </th>
                ))}
                <th scope="col" className={numClass}>Goal</th>
                <th scope="col" className={numClass}>% of goal</th>
                <th scope="col" title="Worked out by the Hub: progress to the goal against the share of the year passed at the latest quarter">
                  Pace <span className="font-normal text-muted">(computed)</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {y.measurables.map((m) => {
                const l = latestQ(m);
                const p = l ? pctOf(l.v, m.target) : null;
                const pace = paceOf(m);
                return (
                  <tr key={m.id} data-testid="year-measurable">
                    <th scope="row" className="min-w-[180px] text-left font-semibold">
                      {m.label}
                      {m.goal !== null && (
                        <span title={`Supports annual goal ${m.goal}`} className="ml-1.5 rounded-full bg-cream px-2 py-0.5 text-[11px] font-bold text-bronze-deep">
                          {`Goal ${m.goal}`}
                        </span>
                      )}
                      {m.note && <span className="mt-0.5 block text-xs font-normal text-muted">{m.note}</span>}
                      <Bar pct={p} />
                    </th>
                    <td className={numClass}>{m.baseline || "—"}</td>
                    {QKEYS.map((k) => (
                      <td key={k} className={cx(numClass, "whitespace-nowrap", k === curN && "bg-sunny/40")}>
                        {m.q[k] || <span className="text-muted">—</span>}
                      </td>
                    ))}
                    <td className={cx(numClass, "font-bold whitespace-nowrap")}>{m.target || "—"}</td>
                    <td className={cx(numClass, p !== null && p >= 100 && "font-bold text-[#1b5e2a]")} data-good={p !== null && p >= 100 ? "true" : undefined}>
                      {p === null ? "—" : `${p}%`}
                    </td>
                    <td>{pace ? <span className={cx("inline-flex rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap", PACE_TONE[pace.status])}>{pace.label}</span> : <span className="text-xs text-muted">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="m-0 px-4 pb-3 text-xs text-muted">% of goal = the latest quarter against the goal. Pace is worked out by the Hub: how far along the goal the latest quarter is, against the share of the year passed (a YTD figure counts from zero, others from the baseline; within 5 points is on pace).</p>
        </ScrollCard>
      ) : (
        <EmptyState>
          <b className="text-ink">No measurables for {year}.</b> {"An admin adds them with Edit, or with the Quarterly Tracker import."}
        </EmptyState>
      )}

      <h2 className="m-0 mt-2 text-xl font-bold">{`Goals for ${year}`}</h2>
      {goals.length === 0 && !edit && <p className="m-0 text-sm text-muted">No goals for {year} yet.</p>}
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {goals.map((g) => (
          <li key={g.id}>
            <Card className="flex flex-col gap-3" aria-label={`Goal ${g.num ?? ""}`} data-testid="goal">
              {edit ? (
                <>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="w-20">
                      <Field label="No.">
                        <input className={smallInput} inputMode="numeric" value={g.num ?? ""} onChange={(e) => setGoal(g.id, { num: /^\d+$/.test(e.target.value) ? Number(e.target.value) : null })} />
                      </Field>
                    </div>
                    <div className="min-w-[220px] flex-[3]">
                      <Field label="Goal">
                        <input className={smallInput} value={g.text} onChange={(e) => setGoal(g.id, { text: e.target.value })} />
                      </Field>
                    </div>
                    <div className="w-44">
                      <Field label="Owner">
                        <input className={smallInput} value={g.owner} onChange={(e) => setGoal(g.id, { owner: e.target.value })} />
                      </Field>
                    </div>
                    <StatusField status={g.status} onChange={(status) => setGoal(g.id, { status })} label={`Status of goal ${g.num ?? ""}`} />
                    <ItemTools label={`goal ${g.num ?? g.text}`} onDelete={() => edit?.((d) => ({ ...d, goals: d.goals.filter((x) => x.id !== g.id) }))} />
                  </div>
                  <Field label="Notes">
                    <textarea className={cx(smallInput, "min-h-14 py-2")} value={g.notes} onChange={(e) => setGoal(g.id, { notes: e.target.value })} />
                  </Field>
                </>
              ) : (
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="m-0 font-semibold">
                      <span className="mr-2 text-bronze-deep">{g.num ?? "•"}.</span>
                      {g.text}
                    </p>
                    {g.owner && <p className="m-0 text-xs text-muted">{g.owner}</p>}
                    {g.notes && <p className="m-0 mt-1 text-sm whitespace-pre-line">{g.notes}</p>}
                  </div>
                  <StatusChip status={g.status} />
                </div>
              )}
              <Checkins goal={g} year={year} setGoal={edit ? setGoal : undefined} />
            </Card>
          </li>
        ))}
      </ol>
      {edit && (
        <div>
          <Button
            variant="outline"
            onClick={() =>
              edit((d) => ({
                ...d,
                goals: [...d.goals, { id: newId("goal"), year, num: Math.max(0, ...d.goals.filter((g) => g.year === year).map((g) => g.num ?? 0)) + 1, owner: "", text: "", notes: "", status: "on", checkins: {} }],
              }))
            }
          >
            Add a goal
          </Button>
          <p className="m-0 mt-1 text-xs text-muted">A goal with no text is left out when you save.</p>
        </div>
      )}
    </div>
  );
}

/** The goal's check-in for each quarter of the year: a status and a note. */
function Checkins({ goal, year, setGoal }: { goal: TGoal; year: number; setGoal?: (id: string, patch: Partial<TGoal>) => void }) {
  const ids = QKEYS.map((k) => `${year}-Q${k}`);
  if (!setGoal && !ids.some((id) => goal.checkins[id])) return null;
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Quarterly check-ins">
      {ids.map((id) => {
        const c = goal.checkins[id];
        const label = `Q${id.slice(6)}`;
        if (!setGoal) {
          return (
            <div key={id} className="rounded-xl bg-white/40 p-2 text-xs ring-1 ring-line/40" data-testid="checkin">
              <div className="flex items-center justify-between gap-2">
                <b>{label}</b>
                {c ? <StatusChip status={c.status} /> : <span className="text-muted">—</span>}
              </div>
              {c?.note && <p className="m-0 mt-1 whitespace-pre-line">{c.note}</p>}
            </div>
          );
        }
        const set = (patch: Partial<{ status: Status; note: string }>) => setGoal(goal.id, { checkins: { ...goal.checkins, [id]: { status: c?.status ?? "on", note: c?.note ?? "", ...patch } } });
        return (
          <div key={id} className="flex flex-col gap-1.5 rounded-xl bg-white/40 p-2 ring-1 ring-line/40">
            <div className="flex items-center justify-between gap-2">
              <b className="text-xs">{`${label} check-in`}</b>
              {c ? (
                <span className="flex items-center gap-1">
                  <StatusField status={c.status} onChange={(status) => set({ status })} label={`Goal ${goal.num ?? ""} ${label} status`} options={STATUSES} names={STATUS_LABEL} />
                  <button
                    type="button"
                    className="min-h-11 px-2 text-xs font-semibold text-red-700"
                    aria-label={`Clear the ${label} check-in`}
                    onClick={() => {
                      const next = { ...goal.checkins };
                      delete next[id];
                      setGoal(goal.id, { checkins: next });
                    }}
                  >
                    Clear
                  </button>
                </span>
              ) : (
                <Button variant="outline" onClick={() => set({})}>
                  Add check-in
                </Button>
              )}
            </div>
            {c && <input className={smallInput} aria-label={`Goal ${goal.num ?? ""} ${label} note`} placeholder="Note" value={c.note} onChange={(e) => set({ note: e.target.value })} />}
          </div>
        );
      })}
    </div>
  );
}

function swap<T>(xs: T[], i: number, j: number): T[] {
  const out = [...xs];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
