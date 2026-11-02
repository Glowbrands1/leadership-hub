"use client";

import { Card, EmptyState, cx, numClass, tableClass } from "@/components/ui";
import { COMPETENCIES, COMPETENCY_LABEL, PULSE_MAX, latestPulse, overallPct, pulsesByDate, signed, type Pulse } from "@/lib/tracker/tracker";

/*
 * The Team Health view of the first tracker version, read-only, fed from the new document through legacyView().
 * The full Team Health tab (all 25 behaviours, trend, where to focus, editing) replaces it in a later update.
 */

const scoreText = (v: number | null) => (v === null ? "—" : `${v} / ${PULSE_MAX}`);

/** The latest pulse (overall %, the five competencies, the lowest-scoring behaviors, notes) and every pulse before it. */
export function TeamHealth({ pulses, canEdit }: { pulses: Pulse[]; canEdit: boolean }) {
  const latest = latestPulse(pulses);
  if (!latest) {
    return (
      <EmptyState>
        <b className="text-ink">No Team Health pulse yet.</b> {canEdit ? "Pulses arrive with the Quarterly Tracker import. Adding and editing them here comes in a later update." : "Until a pulse is added, the quarterly report shows “No data tracked in the Hub yet”."}
      </EmptyState>
    );
  }
  const { pulse, overall, overallChange, changes, lowest, previousDate } = latest;
  return (
    <>
      <Card className="flex flex-col gap-4" aria-label="Latest pulse">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="m-0 text-lg font-bold">{`Pulse ${pulse.date || "(no date)"}`}</h2>
            <p className="m-0 text-xs text-muted">{previousDate ? `Changes are against the pulse of ${previousDate}.` : "The first pulse: nothing to compare with yet."}</p>
          </div>
          <div className="text-right" data-testid="health-overall">
            <div className="text-[11px] font-bold tracking-wide text-muted uppercase">Overall</div>
            <div className="text-3xl font-bold">{overall === null ? "—" : `${overall}%`}</div>
            {overallChange !== null && <div className="text-xs font-semibold text-muted">{signed(overallChange, " pts")}</div>}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className={cx(tableClass, "min-w-[420px]")} aria-label="Competencies">
            <thead>
              <tr>
                <th scope="col">Competency</th>
                <th scope="col" className={numClass}>Score</th>
                <th scope="col" className={numClass}>Change</th>
              </tr>
            </thead>
            <tbody>
              {COMPETENCIES.map((c) => (
                <tr key={c} data-testid="competency-row">
                  <th scope="row" className="text-left font-semibold">
                    {COMPETENCY_LABEL[c]}
                  </th>
                  <td className={numClass}>{scoreText(pulse.scores[c])}</td>
                  <td className={numClass}>{changes[c] === null ? <span className="text-muted">—</span> : signed(changes[c]!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h3 className="m-0 mb-1 text-sm font-bold">Lowest-scoring behaviors</h3>
          {lowest.length ? (
            <div className="overflow-x-auto">
              <table className={cx(tableClass, "min-w-[560px]")} aria-label="Lowest-scoring behaviors">
                <thead>
                  <tr>
                    <th scope="col">Behavior</th>
                    <th scope="col" className={numClass}>Score</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {lowest.map((b) => (
                    <tr key={b.id} data-testid="behavior-row">
                      <th scope="row" className="text-left font-semibold">
                        {b.text}
                      </th>
                      <td className={numClass}>{scoreText(b.score)}</td>
                      <td>{b.owner || <span className="text-muted">—</span>}</td>
                      <td>{b.note || <span className="text-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="m-0 text-sm text-muted">None recorded for this pulse.</p>
          )}
        </div>
        <div>
          <h3 className="m-0 mb-1 text-sm font-bold">Notes for the facilitator</h3>
          <p className="m-0 text-sm whitespace-pre-line">{pulse.facilitatorNotes || <span className="text-muted">None.</span>}</p>
        </div>
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className={cx(tableClass, "min-w-[720px]")} aria-label="Pulse history">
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
            {pulsesByDate(pulses).map((p) => {
              const o = overallPct(p);
              return (
                <tr key={p.id} data-testid="pulse-row">
                  <th scope="row" className="text-left font-semibold whitespace-nowrap">
                    {p.date || "(no date)"}
                  </th>
                  <td className={numClass}>{o === null ? "—" : `${o}%`}</td>
                  {COMPETENCIES.map((c) => (
                    <td key={c} className={numClass}>
                      {p.scores[c] ?? "—"}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="m-0 px-4 pb-3 text-xs text-muted">{`Scores are 1 to ${PULSE_MAX}. Overall is the average of the scored competencies as a share of ${PULSE_MAX}.`}</p>
      </Card>
    </>
  );
}
