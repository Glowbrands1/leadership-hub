"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Button, Card, Eyebrow, EmptyState, Field, PillTabs, cx, inputClass, numClass, tableClass } from "@/components/ui";
import type { Rock } from "@/lib/meetings/types";
import type { TrackerSave } from "@/lib/tracker/data.server";
import {
  COMPETENCIES,
  COMPETENCY_LABEL,
  KINDS,
  PULSE_MAX,
  latestPulse,
  newPulse,
  overallPct,
  pulsesByDate,
  signed,
  type Pulse,
  PACE_LABEL,
  QUARTERS,
  UNITS,
  formatMeasure,
  glideLabel,
  glidePath,
  newMeasurable,
  pace,
  pctOfGoal,
  readTracker,
  rocksByQuarter,
  type LoadedTracker,
  type Measurable,
  type PaceStatus,
  type TrackerDoc,
} from "@/lib/tracker/tracker";

export type SaveTrackerFn = (expectedVersion: number, doc: Record<string, unknown>) => Promise<TrackerSave>;

type Tab = "measurables" | "rocks" | "glide" | "health";
const TABS = [
  { id: "measurables", label: "Measurables" },
  { id: "rocks", label: "Rocks by quarter" },
  { id: "glide", label: "3-Year Glide Path" },
  { id: "health", label: "Team Health" },
] as const;

const PACE_TONE: Record<PaceStatus, "ok" | "warn" | "bad"> = { ahead: "ok", on: "ok", behind: "bad" };
const UNIT_LABEL: Record<(typeof UNITS)[number], string> = { number: "Number", currency: "Dollars", percent: "Percent" };
const KIND_LABEL: Record<(typeof KINDS)[number], string> = { ytd: "Adds up over the year (year to date)", level: "A count at a point in time" };

const pct = (v: number | null) => (v === null ? "" : `${Math.round(v * 100)}%`);
const toNum = (s: string): number | null => (s.trim() === "" || !Number.isFinite(Number(s)) ? null : Number(s));
const toYear = (s: string): number | null => (/^\d{4}$/.test(s.trim()) ? Number(s) : null);
const newId = () => `m-${Math.random().toString(36).slice(2, 10)}`;

/**
 * The company tracker: quarterly measurables (with % of goal and a pace chip) and rock completion by quarter.
 * Everyone who can open it reads it; hub admins get Edit, which saves on top of the version they loaded.
 */
export function TrackerView({
  initial,
  rocks,
  canEdit,
  save,
  today,
  readOnly,
}: {
  initial: LoadedTracker;
  /** The Leadership meeting's rocks, or null when this person cannot read them. */
  rocks: Rock[] | null;
  canEdit: boolean;
  save?: SaveTrackerFn;
  /** YYYY-MM-DD, the business day: the default year for a new measurable. */
  today: string;
  /** An old version: no editing; the page adds its own banner and restore button. */
  readOnly?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("measurables");
  const [version, setVersion] = useState(initial.version);
  const [doc, setDoc] = useState<TrackerDoc>(() => readTracker(initial.doc));
  const [draft, setDraft] = useState<TrackerDoc | null>(null);
  const [status, setStatus] = useState<{ kind: "idle" | "saving" | "saved" } | { kind: "error"; message: string } | { kind: "stale"; latest: LoadedTracker }>({ kind: "idle" });

  const editing = draft !== null;
  const shown = draft ?? doc;
  const year = Number(today.slice(0, 4));

  async function onSave(on = version) {
    if (!draft || !save) return;
    setStatus({ kind: "saving" });
    const res = await save(on, draft as unknown as Record<string, unknown>);
    if (res.ok) {
      setVersion(res.version);
      setDoc(readTracker(draft));
      setDraft(null);
      setStatus({ kind: "saved" });
    } else if (res.kind === "stale") setStatus({ kind: "stale", latest: res.latest });
    else setStatus({ kind: "error", message: res.message });
  }

  function loadTheirs(latest: LoadedTracker) {
    setVersion(latest.version);
    setDoc(readTracker(latest.doc));
    setDraft(null);
    setStatus({ kind: "idle" });
  }

  const editM = (id: string, patch: Partial<Measurable>) => setDraft((d) => d && { ...d, measurables: d.measurables.map((m) => (m.id === id ? { ...m, ...patch } : m)) });

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>TRACKER</Eyebrow>
          <h1 className="m-0 mt-0.5 text-[26px] font-bold">Quarterly Tracker</h1>
          <p className="m-0 mt-1 max-w-[70ch] text-sm text-muted">Quarterly measurables against the year&apos;s targets, rocks done each quarter, the 3-year glide path and Team Health. % of goal, pace and the glide path are worked out from the numbers; nothing is typed twice.</p>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/meetings/tracker/history" className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-bronze-deep hover:underline">
              History
            </Link>
            {canEdit && !editing && (
              <Button variant="primary" onClick={() => (setDraft(structuredClone(doc)), setStatus({ kind: "idle" }), setTab(tab === "health" ? "health" : "measurables"))}>
                Edit
              </Button>
            )}
            {editing && (
              <>
                <Button onClick={() => (setDraft(null), setStatus({ kind: "idle" }))}>Cancel</Button>
                <Button variant="primary" onClick={() => onSave()} disabled={status.kind === "saving"}>
                  {status.kind === "saving" ? "Saving…" : "Save"}
                </Button>
              </>
            )}
          </div>
        )}
      </header>

      <p role="status" aria-live="polite" data-testid="tracker-status" data-status={status.kind} className={cx("m-0 text-sm", status.kind === "error" || status.kind === "stale" ? "font-semibold text-warn-ink" : "text-muted", status.kind === "idle" && "sr-only")}>
        {status.kind === "saved" ? "Saved." : status.kind === "saving" ? "Saving…" : status.kind === "error" ? `Not saved: ${status.message}` : status.kind === "stale" ? "Not saved: someone else saved a newer version while you were editing." : ""}
      </p>
      {status.kind === "stale" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[10px] border border-warn bg-warn/30 p-4 text-sm">
          <span className="min-w-0 flex-1">Your edits are still here. Load their version (your edits are dropped), or save yours on top of it (theirs stays in History).</span>
          <Button onClick={() => loadTheirs(status.latest)}>Load their version</Button>
          <Button variant="primary" onClick={() => onSave(status.latest.version)}>
            Save mine on top
          </Button>
        </div>
      )}

      <PillTabs tabs={TABS} value={tab} onChange={setTab} label="Tracker views" idPrefix="tracker" />

      {tab === "measurables" && (
        <div id="tracker-panel-measurables" role="tabpanel" aria-labelledby="tracker-tab-measurables" className="flex flex-col gap-4">
          {editing ? (
            <EditMeasurables draft={draft} year={year} editM={editM} setDraft={setDraft} />
          ) : (
            <MeasurablesTable doc={shown} canEdit={canEdit && !readOnly} />
          )}
        </div>
      )}
      {tab === "health" && (
        <div id="tracker-panel-health" role="tabpanel" aria-labelledby="tracker-tab-health" className="flex flex-col gap-4">
          {editing ? <EditPulses draft={draft} today={today} setDraft={setDraft} /> : <TeamHealth pulses={shown.pulses} canEdit={canEdit && !readOnly} />}
        </div>
      )}
      {tab === "glide" && (
        <div id="tracker-panel-glide" role="tabpanel" aria-labelledby="tracker-tab-glide">
          <GlidePathTable doc={shown} />
        </div>
      )}
      {tab === "rocks" && (
        <div id="tracker-panel-rocks" role="tabpanel" aria-labelledby="tracker-tab-rocks">
          <RocksByQuarter rocks={rocks} standard={shown.rockStandardPct} />
        </div>
      )}
    </div>
  );
}

function MeasurablesTable({ doc, canEdit }: { doc: TrackerDoc; canEdit: boolean }) {
  const list = doc.measurables.filter((m) => !m.archived);
  if (!list.length) {
    return (
      <EmptyState>
        <b className="text-ink">No measurables tracked yet.</b> {canEdit ? "Press Edit to add the first one: its name, the baseline, the year's target and each quarter's actual." : "A Leadership Hub admin adds them. Until then the quarterly report shows “No data tracked in the Hub yet”."}
      </EmptyState>
    );
  }
  return (
    <ScrollCard label="Quarterly measurables">
      <table className={cx(tableClass, TIGHT, "min-w-[820px]")} aria-label="Quarterly measurables">
        <thead>
          <tr>
            <th scope="col">Measurable</th>
            <th scope="col" className={numClass}>Baseline</th>
            {QUARTERS.map((q) => (
              <th key={q} scope="col" className={numClass}>
                {q}
              </th>
            ))}
            <th scope="col" className={numClass}>Target</th>
            <th scope="col" className={numClass}>% of goal</th>
            <th scope="col">Pace</th>
          </tr>
        </thead>
        <tbody>
          {list.map((m) => {
            const p = pace(m);
            return (
              <tr key={m.id} data-testid="measurable-row">
                <th scope="row" className="min-w-[170px] max-w-[240px] text-left font-semibold">
                  {m.name || "Untitled measurable"}
                  {m.year !== null && <span className="ml-1.5 text-xs font-normal text-muted">{m.year}</span>}
                  {m.footnote && <span className="mt-0.5 block text-xs font-normal text-muted">{m.footnote}</span>}
                </th>
                <td className={numClass}>
                  {formatMeasure(m.baseline, m.unit)}
                  {m.baselineYear !== null && m.baseline !== null && <span className="block text-[11px] text-muted">{m.baselineYear}</span>}
                </td>
                {QUARTERS.map((q) => {
                  const a = m.actuals[q];
                  return (
                    <td key={q} className={numClass}>
                      {a?.value != null ? formatMeasure(a.value, m.unit) : <span className="text-muted">—</span>}
                      {a?.asOf && (
                        <span className="block text-[11px] whitespace-nowrap text-muted" title={`as of ${a.asOf}`}>
                          as of {shortDay(a.asOf)}
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className={numClass}>
                  {formatMeasure(m.annualTarget, m.unit) || <span className="text-muted">—</span>}
                  {m.longTarget !== null && (
                    <span className="block text-[11px] whitespace-nowrap text-muted" data-testid="long-target">
                      {`${m.longTargetYear ?? "Long-term"}: ${formatMeasure(m.longTarget, m.unit)}`}
                    </span>
                  )}
                </td>
                <td className={numClass}>{pct(pctOfGoal(m)) || <span className="text-muted">—</span>}</td>
                <td>
                  {p ? (
                    <Badge tone={PACE_TONE[p.status]} title={`${pct(p.progress)} of the way vs ${pct(p.expected)} of the year passed`}>
                      {PACE_LABEL[p.status]}
                    </Badge>
                  ) : (
                    <span className="text-xs text-muted">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="m-0 px-4 pb-3 text-xs text-muted">
        Under each target is the long-term (3-year) target and its year. Pace compares how far along the year&apos;s target the latest quarter is with how much of the year had passed on its as-of date (within 5 points is on pace). Year-to-date measurables count from zero; point-in-time ones from the baseline.
      </p>
    </ScrollCard>
  );
}

function EditMeasurables({ draft, year, editM, setDraft }: { draft: TrackerDoc; year: number; editM: (id: string, patch: Partial<Measurable>) => void; setDraft: (f: (d: TrackerDoc | null) => TrackerDoc | null) => void }) {
  const list = draft.measurables;
  return (
    <>
      <Card className="flex flex-wrap items-end gap-4">
        <Field label="Rock standard (% done each quarter)">
          <input className={cx(inputClass, "w-28")} type="number" min={1} max={100} value={draft.rockStandardPct} onChange={(e) => setDraft((d) => d && { ...d, rockStandardPct: Math.min(100, Math.max(1, toNum(e.target.value) ?? 80)) })} />
        </Field>
        <p className="m-0 max-w-[60ch] text-xs text-muted">Changes are kept on this page until you press Save. Every save is kept in History and can be restored.</p>
      </Card>
      {list.map((m) => {
        const label = m.name || "New measurable";
        return (
          <Card key={m.id} className="flex flex-col gap-3" aria-label={`Edit ${label}`} data-testid="measurable-edit">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[240px] flex-[2]">
                <Field label="Name">
                  <input className={inputClass} value={m.name} maxLength={200} onChange={(e) => editM(m.id, { name: e.target.value })} />
                </Field>
              </div>
              <div className="min-w-[140px] flex-1">
                <Field label="Unit">
                  <select className={inputClass} value={m.unit} onChange={(e) => editM(m.id, { unit: e.target.value as Measurable["unit"] })}>
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABEL[u]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="min-w-[240px] flex-[2]">
                <Field label="How it counts">
                  <select className={inputClass} value={m.kind} onChange={(e) => editM(m.id, { kind: e.target.value as Measurable["kind"] })}>
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="min-w-[160px] flex-1">
                <Field label="Better when">
                  <select className={inputClass} value={m.higherIsBetter ? "higher" : "lower"} onChange={(e) => editM(m.id, { higherIsBetter: e.target.value === "higher" })}>
                    <option value="higher">Higher</option>
                    <option value="lower">Lower</option>
                  </select>
                </Field>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <Field label="Baseline year">
                <input className={inputClass} inputMode="numeric" value={m.baselineYear ?? ""} onChange={(e) => editM(m.id, { baselineYear: toYear(e.target.value) })} />
              </Field>
              <Field label="Baseline">
                <input className={inputClass} type="number" step="any" value={m.baseline ?? ""} onChange={(e) => editM(m.id, { baseline: toNum(e.target.value) })} />
              </Field>
              <Field label="Target year">
                <input className={inputClass} inputMode="numeric" value={m.year ?? ""} onChange={(e) => editM(m.id, { year: toYear(e.target.value) })} />
              </Field>
              <Field label="Annual target">
                <input className={inputClass} type="number" step="any" value={m.annualTarget ?? ""} onChange={(e) => editM(m.id, { annualTarget: toNum(e.target.value) })} />
              </Field>
              <Field label="Long-term year">
                <input className={inputClass} inputMode="numeric" value={m.longTargetYear ?? ""} onChange={(e) => editM(m.id, { longTargetYear: toYear(e.target.value) })} />
              </Field>
              <Field label="Long-term target">
                <input className={inputClass} type="number" step="any" value={m.longTarget ?? ""} onChange={(e) => editM(m.id, { longTarget: toNum(e.target.value) })} />
              </Field>
            </div>
            <fieldset className="m-0 grid grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-2 2xl:grid-cols-4">
              <legend className="mb-1 text-[13px] font-semibold text-muted">Quarterly actuals{m.year !== null ? ` (${m.year})` : ""}</legend>
              {QUARTERS.map((q) => {
                const a = m.actuals[q] ?? { value: null, asOf: "" };
                const set = (patch: Partial<typeof a>) => editM(m.id, { actuals: { ...m.actuals, [q]: { ...a, ...patch } } });
                return (
                  <div key={q} className="flex gap-2 rounded-xl bg-white/40 p-2 ring-1 ring-line/40">
                    <label className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] font-semibold text-muted">
                      {q} actual
                      <input className={inputClass} type="number" step="any" aria-label={`${label}: ${q} actual`} value={a.value ?? ""} onChange={(e) => set({ value: toNum(e.target.value) })} />
                    </label>
                    <label className="flex min-w-0 flex-1 flex-col gap-1 text-[12px] font-semibold text-muted">
                      As of
                      <input className={inputClass} type="date" aria-label={`${label}: ${q} as of`} value={a.asOf} onChange={(e) => set({ asOf: e.target.value })} />
                    </label>
                  </div>
                );
              })}
            </fieldset>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[240px] flex-1">
                <Field label="Footnote">
                  <input className={inputClass} value={m.footnote} maxLength={1000} onChange={(e) => editM(m.id, { footnote: e.target.value })} />
                </Field>
              </div>
              <Button variant="outline" onClick={() => setDraft((d) => d && { ...d, measurables: d.measurables.filter((x) => x.id !== m.id) })} aria-label={`Remove ${label}`}>
                Remove
              </Button>
            </div>
          </Card>
        );
      })}
      <div>
        <Button onClick={() => setDraft((d) => d && { ...d, measurables: [...d.measurables, newMeasurable(newId(), year)] })}>Add a measurable</Button>
      </div>
    </>
  );
}

function RocksByQuarter({ rocks, standard }: { rocks: Rock[] | null; standard: number }) {
  if (rocks === null) {
    return (
      <EmptyState>
        <b className="text-ink">Rocks are not available to you.</b> Rock completion comes from the Leadership L10&apos;s rocks, which only its members can open.
      </EmptyState>
    );
  }
  const rows = rocksByQuarter(rocks, standard);
  if (!rows.length)
    return (
      <EmptyState>
        <b className="text-ink">No rocks yet.</b> Rock completion by quarter appears once the Leadership L10 has rocks with due dates.
      </EmptyState>
    );
  return (
    <Card className="overflow-x-auto p-0">
      <table className={cx(tableClass, "min-w-[640px]")} aria-label="Rock completion by quarter">
        <thead>
          <tr>
            <th scope="col">Quarter (by due date)</th>
            <th scope="col" className={numClass}>Rocks done</th>
            <th scope="col" className={numClass}>Company rocks done</th>
            <th scope="col">{`Standard (${standard}%)`}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-testid="rock-quarter">
              <th scope="row" className="text-left font-semibold">
                {r.label}
              </th>
              <td className={numClass}>{`${r.done} of ${r.total} (${r.pct}%)`}</td>
              <td className={numClass}>{r.companyTotal ? `${r.companyDone} of ${r.companyTotal}` : "—"}</td>
              <td>{r.key === "none" ? <span className="text-xs text-muted">—</span> : <Badge tone={r.meetsStandard ? "ok" : "bad"}>{r.meetsStandard ? "Meets standard" : "Below standard"}</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 px-4 pb-3 text-xs text-muted">From the Leadership L10&apos;s rocks, including archived ones, grouped by each rock&apos;s due date.</p>
    </Card>
  );
}

/** The straight line from each measurable's baseline to its long-term target, and where the latest actual sits. */
function GlidePathTable({ doc }: { doc: TrackerDoc }) {
  const rows = doc.measurables.filter((m) => !m.archived).map((m) => ({ m, g: glidePath(m) }));
  const withPath = rows.filter((r) => r.g !== null);
  if (!withPath.length) {
    return (
      <EmptyState>
        <b className="text-ink">No glide path yet.</b> A measurable gets one when it has a baseline (with its year) and a long-term target (with a later year). Nothing else is typed: the path is a straight line between the two.
      </EmptyState>
    );
  }
  const years = [...new Set(withPath.flatMap((r) => r.g!.waypoints.map((w) => w.year)))].sort((a, b) => a - b);
  return (
    <ScrollCard label="3-year glide path">
      <table className={cx(tableClass, TIGHT, "min-w-[760px]")} aria-label="3-year glide path">
        <thead>
          <tr>
            <th scope="col">Measurable</th>
            <th scope="col">Status</th>
            <th scope="col" className={numClass}>Baseline</th>
            {years.map((y) => (
              <th key={y} scope="col" className={numClass}>
                {`Path ${y}`}
              </th>
            ))}
            <th scope="col" className={numClass}>Latest</th>
            <th scope="col" className={numClass}>Path then</th>
          </tr>
        </thead>
        <tbody>
          {withPath.map(({ m, g }) => (
            <tr key={m.id} data-testid="glide-row">
              <th scope="row" className="min-w-[200px] max-w-[280px] text-left font-semibold">
                {m.name || "Untitled measurable"}
              </th>
              <td>{g!.check ? <Badge tone={g!.check.onPath ? "ok" : "bad"}>{glideLabel(g!.check, m.unit)}</Badge> : <span className="text-xs text-muted">No actual yet</span>}</td>
              <td className={numClass}>
                {formatMeasure(m.baseline, m.unit)}
                <span className="block text-[11px] text-muted">{m.baselineYear}</span>
              </td>
              {years.map((y) => {
                const w = g!.waypoints.find((x) => x.year === y);
                return (
                  <td key={y} className={numClass}>
                    {w ? formatMeasure(Math.round(w.value * 100) / 100, m.unit) : <span className="text-muted">—</span>}
                  </td>
                );
              })}
              <td className={numClass}>
                {g!.check ? formatMeasure(g!.check.actual, m.unit) : <span className="text-muted">—</span>}
                {g!.check?.asOf && <span className="block text-[11px] whitespace-nowrap text-muted">as of {g!.check.asOf}</span>}
              </td>
              <td className={numClass}>{g!.check ? formatMeasure(Math.round(g!.check.expected * 100) / 100, m.unit) : <span className="text-muted">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 px-4 pb-3 text-xs text-muted">
        Each path is a straight line from the baseline to the long-term target, taken from the Measurables tab. &ldquo;Path then&rdquo; is where the line is on the latest actual&apos;s as-of date (for year-to-date measurables, that share of the year&apos;s waypoint).
        {rows.length > withPath.length && ` ${rows.length - withPath.length} measurable(s) have no baseline or long-term target yet, so no path.`}
      </p>
    </ScrollCard>
  );
}

const scoreText = (v: number | null) => (v === null ? "—" : `${v} / ${PULSE_MAX}`);

/** The latest pulse (overall %, the five competencies, the lowest-scoring behaviors, notes) and every pulse before it. */
function TeamHealth({ pulses, canEdit }: { pulses: Pulse[]; canEdit: boolean }) {
  const latest = latestPulse(pulses);
  if (!latest) {
    return (
      <EmptyState>
        <b className="text-ink">No Team Health pulse yet.</b> {canEdit ? "Press Edit to add one: the date, the five competency scores (1 to 5), the lowest-scoring behaviors and facilitator notes." : "A Leadership Hub admin adds each pulse. Until then the quarterly report shows “No data tracked in the Hub yet”."}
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

const scoreOf = (s: string): number | null => {
  const n = toNum(s);
  return n === null ? null : Math.min(PULSE_MAX, Math.max(1, n));
};

/** Admin entry: one pulse per date, newest first. Kept on the page until Save, like the measurables. */
function EditPulses({ draft, today, setDraft }: { draft: TrackerDoc; today: string; setDraft: (f: (d: TrackerDoc | null) => TrackerDoc | null) => void }) {
  const editP = (id: string, f: (p: Pulse) => Pulse) => setDraft((d) => d && { ...d, pulses: d.pulses.map((p) => (p.id === id ? f(p) : p)) });
  return (
    <>
      <div>
        <Button onClick={() => setDraft((d) => d && { ...d, pulses: [newPulse(newId().replace("m-", "p-"), today), ...d.pulses] })}>Add a pulse</Button>
      </div>
      {draft.pulses.length === 0 && <p className="m-0 text-sm text-muted">No pulses yet. Add one, fill it in, then Save.</p>}
      {pulsesByDate(draft.pulses).map((p) => {
        const label = `Pulse ${p.date || "(no date)"}`;
        return (
          <Card key={p.id} className="flex flex-col gap-3" aria-label={`Edit ${label}`} data-testid="pulse-edit">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-48">
                <Field label="Pulse date">
                  <input className={inputClass} type="date" value={p.date} onChange={(e) => editP(p.id, (x) => ({ ...x, date: e.target.value }))} />
                </Field>
              </div>
              <span className="text-sm text-muted">{`Overall: ${overallPct(p) ?? "—"}${overallPct(p) === null ? "" : "%"}`}</span>
              <span className="flex-1" />
              <Button variant="outline" onClick={() => setDraft((d) => d && { ...d, pulses: d.pulses.filter((x) => x.id !== p.id) })} aria-label={`Remove ${label}`}>
                Remove pulse
              </Button>
            </div>
            <fieldset className="m-0 grid grid-cols-2 gap-3 border-0 p-0 sm:grid-cols-3 lg:grid-cols-5">
              <legend className="mb-1 text-[13px] font-semibold text-muted">{`Scores (1 to ${PULSE_MAX})`}</legend>
              {COMPETENCIES.map((c) => (
                <Field key={c} label={COMPETENCY_LABEL[c]}>
                  <input className={inputClass} type="number" min={1} max={PULSE_MAX} step="0.1" value={p.scores[c] ?? ""} onChange={(e) => editP(p.id, (x) => ({ ...x, scores: { ...x.scores, [c]: scoreOf(e.target.value) } }))} />
                </Field>
              ))}
            </fieldset>
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-1 text-[13px] font-semibold text-muted">Lowest-scoring behaviors</legend>
              {p.behaviors.map((b, i) => {
                const setB = (patch: Partial<typeof b>) => editP(p.id, (x) => ({ ...x, behaviors: x.behaviors.map((y) => (y.id === b.id ? { ...y, ...patch } : y)) }));
                const n = `Behavior ${i + 1}`;
                return (
                  <div key={b.id} className="grid grid-cols-1 gap-2 rounded-xl bg-white/40 p-2 ring-1 ring-line/40 sm:grid-cols-[2fr_90px_1fr_2fr_auto] sm:items-end">
                    <Field label={n}>
                      <input className={inputClass} value={b.text} maxLength={300} onChange={(e) => setB({ text: e.target.value })} />
                    </Field>
                    <Field label="Score">
                      <input className={inputClass} type="number" min={1} max={PULSE_MAX} step="0.1" aria-label={`${n} score`} value={b.score ?? ""} onChange={(e) => setB({ score: scoreOf(e.target.value) })} />
                    </Field>
                    <Field label="Owner">
                      <input className={inputClass} aria-label={`${n} owner`} value={b.owner} maxLength={120} onChange={(e) => setB({ owner: e.target.value })} />
                    </Field>
                    <Field label="Note">
                      <input className={inputClass} aria-label={`${n} note`} value={b.note} maxLength={1000} onChange={(e) => setB({ note: e.target.value })} />
                    </Field>
                    <Button variant="outline" aria-label={`Remove ${n}`} onClick={() => editP(p.id, (x) => ({ ...x, behaviors: x.behaviors.filter((y) => y.id !== b.id) }))}>
                      Remove
                    </Button>
                  </div>
                );
              })}
              <div>
                <Button onClick={() => editP(p.id, (x) => ({ ...x, behaviors: [...x.behaviors, { id: newId().replace("m-", "b-"), text: "", score: null, owner: "", note: "" }] }))}>Add a behavior</Button>
              </div>
            </fieldset>
            <Field label="Notes for the facilitator">
              <textarea className={cx(inputClass, "min-h-24 py-2")} maxLength={4000} value={p.facilitatorNotes} onChange={(e) => editP(p.id, (x) => ({ ...x, facilitatorNotes: e.target.value }))} />
            </Field>
          </Card>
        );
      })}
    </>
  );
}

/** Tighter cells for the wide tracker tables (the shared table style pads 16px a side). */
const TIGHT = "[&_:is(th,td)]:px-3! [&_:is(th,td)]:first:pl-4! [&_:is(th,td)]:last:pr-4!";

/** "2026-03-31" → "03/31" (the year is the measurable's, shown next to its name; the full date is in the tooltip). */
const shortDay = (d: string) => d.slice(5).replace("-", "/");

/**
 * A card that scrolls its table sideways when the screen is too narrow, and says so: a "Scroll sideways" cue and a
 * fade on the right edge appear only while there is more to the right.
 */
function ScrollCard({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      ro?.disconnect();
    };
  }, []);
  return (
    <Card className="relative p-0">
      {more && (
        <p className="m-0 px-4 pt-3 text-xs font-semibold text-bronze-deep" data-testid="scroll-cue">
          Scroll sideways to see every column →
        </p>
      )}
      <div ref={ref} className="overflow-x-auto" role="region" aria-label={`${label}, scrollable`} tabIndex={more ? 0 : undefined}>
        {children}
      </div>
      {more && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-10 rounded-r-[inherit] bg-gradient-to-l from-white/80 to-transparent" />}
    </Card>
  );
}

