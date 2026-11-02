"use client";

import { Card, EmptyState, cx } from "@/components/ui";
import { STATUS_LABEL, defaultQuarter, defaultYear, fmtDate, latestQ, pctOf, rockGroups, rockScore, type TrackerV2 } from "@/lib/tracker/v2";
import { Bar, QuarterSelect, StatusChip } from "../parts";
import { quarterIds, quarterLabel } from "./quarters";

/** The quarter at a glance: this year's measurables, the quarter's rocks, the annual goals, the 3-year plan, long-term issues. */
export function Overview({ doc, today, quarter, setQuarter }: { doc: TrackerV2; today: string; quarter: string; setQuarter: (q: string) => void }) {
  const ids = quarterIds(doc, today);
  const q = doc.quarters.find((x) => x.id === quarter);
  const year = Number(quarter.slice(0, 4)) || defaultYear(doc, today);
  const y = doc.years.find((x) => x.year === year);
  const rocks = doc.rocks.filter((r) => r.quarter === quarter);
  const score = rockScore(rocks);
  const goals = doc.goals.filter((g) => g.year === year).sort((a, b) => (a.num ?? 99) - (b.num ?? 99));
  const open = doc.issues.filter((i) => i.status === "open").length;
  const ty = doc.plan.threeyear;
  const empty = !doc.quarters.length && !doc.rocks.length && !doc.years.length && !doc.goals.length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold" data-testid="overview-quarter">
            {quarterLabel(doc, quarter)}
          </h2>
          <p className="m-0 text-sm text-muted">
            {q?.meetingDate ? `Quarterly meeting ${fmtDate(q.meetingDate)}` : "No quarterly meeting date yet"}
            {q?.period ? ` · ${q.period}` : ""}
            {quarter === defaultQuarter(doc, today) ? " · current quarter" : ""}
          </p>
        </div>
        <QuarterSelect ids={ids} value={quarter} onChange={setQuarter} labelOf={(id) => quarterLabel(doc, id)} />
      </div>
      {empty && (
        <EmptyState>
          <b className="text-ink">Nothing tracked yet.</b> An admin can import the Quarterly Tracker export, or press Edit and add the first quarter, rocks and measurables.
        </EmptyState>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="flex flex-col gap-3" aria-label={`${year} measurables`}>
          <h3 className="m-0 text-base font-bold">{`${year} measurables`}</h3>
          {y?.measurables.length ? (
            <table className="w-full border-separate border-spacing-0 text-sm" aria-label={`${year} measurables, latest`}>
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th scope="col" className="pb-1 font-semibold">Measurable</th>
                  <th scope="col" className="pb-1 text-right font-semibold">Goal</th>
                  <th scope="col" className="pb-1 text-right font-semibold">Latest</th>
                  <th scope="col" className="pb-1 text-right font-semibold">%</th>
                </tr>
              </thead>
              <tbody>
                {y.measurables.map((m) => {
                  const l = latestQ(m);
                  const p = l ? pctOf(l.v, m.target) : null;
                  return (
                    <tr key={m.id} data-testid="overview-measurable">
                      <th scope="row" className="border-t border-line/50 py-2 pr-2 text-left font-semibold">
                        {m.label}
                        <Bar pct={p} />
                      </th>
                      <td className="border-t border-line/50 py-2 text-right font-mono tabular-nums">{m.target || "—"}</td>
                      <td className="border-t border-line/50 py-2 pl-2 text-right font-mono tabular-nums">{l ? `${l.v} Q${l.n}` : "—"}</td>
                      <td className={cx("border-t border-line/50 py-2 pl-2 text-right font-mono tabular-nums", p !== null && p >= 100 && "font-bold text-[#1b5e2a]")}>{p === null ? "—" : `${p}%`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="m-0 text-sm text-muted">No measurables for {year} yet.</p>
          )}
        </Card>
        <Card className="flex flex-col gap-3" aria-label="Rocks this quarter">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="m-0 text-base font-bold">Rocks this quarter</h3>
            <span className="text-sm font-bold" data-testid="overview-rock-score">
              {score.n ? `${score.d}/${score.n} (${score.pct}%)` : "No rocks"}
            </span>
          </div>
          {rockGroups(doc.rocks, quarter).map((g) => (
            <div key={g.key}>
              <div className="text-xs font-bold tracking-wide text-muted uppercase">{g.title}</div>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {g.rocks.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0">{r.title}</span>
                    <StatusChip status={r.status} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Card>
        <Card className="flex flex-col gap-3" aria-label={`Goals for ${year}`}>
          <h3 className="m-0 text-base font-bold">{`Goals for ${year}`}</h3>
          {goals.length ? (
            <ol className="m-0 flex list-none flex-col gap-2 p-0">
              {goals.map((g) => (
                <li key={g.id} className="flex items-start justify-between gap-2 text-sm">
                  <span className="min-w-0">
                    <b className="mr-1.5">{g.num ?? "•"}.</b>
                    {g.text}
                    {g.owner && <span className="text-muted">{` · ${g.owner}`}</span>}
                  </span>
                  <StatusChip status={g.status} label={STATUS_LABEL[g.status]} />
                </li>
              ))}
            </ol>
          ) : (
            <p className="m-0 text-sm text-muted">No goals for {year} yet.</p>
          )}
        </Card>
        <Card className="flex flex-col gap-3" aria-label="3-year plan and long-term issues">
          <h3 className="m-0 text-base font-bold">3-year plan</h3>
          {ty.revenue || ty.futureDate || ty.measurables.length ? (
            <>
              <p className="m-0 text-sm">
                {ty.revenue && <b>{ty.revenue}</b>}
                {ty.futureDate && <span className="text-muted">{` by ${ty.futureDate}`}</span>}
              </p>
              <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                {ty.measurables.map((m) => (
                  <li key={m.id} className="flex justify-between gap-2">
                    <span>{m.label}</span>
                    <span className="font-mono tabular-nums">{`${m.actual || "—"} / ${m.target || "—"}`}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="m-0 text-sm text-muted">No 3-year plan yet.</p>
          )}
          <h3 className="m-0 mt-2 text-base font-bold">Long-term issues</h3>
          <p className="m-0 text-sm" data-testid="overview-issues">{`${open} open · ${doc.issues.length - open} closed`}</p>
        </Card>
      </div>
    </div>
  );
}
