import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { Card, PageHeader } from "@/components/ui";

/** Joins class names. (ui.tsx's cx is a client function, which a server component cannot call.) */
const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");
import { PrintButton } from "../../_components/PrintButton";
import { readDoc } from "@/lib/meetings/doc";
import type { CellTone } from "@/lib/meetings/doc";
import { isMeetingKey, MEETING_KEYS } from "@/lib/meetings/config";
import { listMyMeetings, listRecaps, loadMeeting } from "@/lib/meetings/data.server";
import { loadTracker } from "@/lib/tracker/data.server";
import { legacyView, readTrackerV2 } from "@/lib/tracker/v2";
import { businessDate as businessDateForReport } from "@/lib/meetings/dueStatus";
import {
  COMPETENCIES,
  COMPETENCY_LABEL,
  PACE_LABEL,
  PULSE_MAX,
  QUARTERS,
  formatMeasure,
  glideLabel,
  glidePath,
  latestPulse,
  overallPct,
  pace,
  pctOfGoal,
  pulsesByDate,
  rocksByQuarter,
  signed,
  type Measurable,
  type TrackerDoc,
} from "@/lib/tracker/tracker";
import type { Rock } from "@/lib/meetings/types";
import {
  NOT_TRACKED,
  NO_DATA,
  companyPageHasData,
  contents,
  goalsSection,
  hasCompanyPages,
  issuesSection,
  metricsSection,
  planSection,
  quarterLabel,
  recapsSection,
  reportDate,
  seatTree,
  type RockLine,
  type SeatNode,
  type StatusWord,
} from "@/lib/meetings/report";
import "./report.css";

export const metadata: Metadata = { title: "Meeting report" };

const COMPANY = "JB & Associates";

/** The five meetings are a fixed list, so the page shell can be prepared ahead; the report itself loads per request. */
export function generateStaticParams() {
  return MEETING_KEYS.map((key) => ({ key }));
}

/** One meeting's report (Export PDF): only that meeting's data, for people who may open that meeting. */
export default function ReportPage({ params }: { params: Promise<{ key: string }> }) {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the report…</p>}>
      <Report params={params} />
    </Suspense>
  );
}

const STATUS: Record<StatusWord, string> = {
  Done: "border border-[#1b5e2a] bg-[#e1f1e4] text-[#154a21]",
  "On track": "bg-ok text-ink",
  "Off track": "bg-warn text-warn-ink",
};
const TONE: Record<CellTone, string> = {
  empty: "text-muted",
  negative: "font-semibold text-red-700",
  bad: "font-semibold text-red-700",
  near: "text-ink",
  good: "font-semibold text-green-700",
};
const MARK: Record<CellTone, string> = { empty: "", negative: "✗", bad: "✗", near: "", good: "✓" };

function Chip({ status }: { status: StatusWord }) {
  return <span className={cx("inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap", STATUS[status])}>{status}</span>;
}

/** One printed page: a header band (section title, company, subtitle), then the section. */
function Sheet({ id, title, subtitle, children }: { id: string; title: string; subtitle: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="report-sheet glass flex flex-col gap-4 p-6">
      <header className="report-band flex flex-wrap items-end justify-between gap-2 border-b border-line/60 pb-3">
        <div>
          <h2 id={`${id}-title`} className="m-0 text-[26px] leading-tight font-bold tracking-tight">
            {title}
          </h2>
          <p className="m-0 text-sm text-muted">{subtitle}</p>
        </div>
        <span className="text-sm font-semibold text-bronze-deep">{COMPANY}</span>
      </header>
      {children}
    </section>
  );
}

function Box({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx("report-box overflow-hidden rounded-2xl border border-line/60 bg-white/70", className)}>
      <h3 className="m-0 bg-cream px-4 py-2 text-sm font-bold">{title}</h3>
      <div className="px-4 py-3 text-sm">{children}</div>
    </div>
  );
}

const Empty = () => <p className="m-0 text-sm text-muted" data-testid="report-empty">{NO_DATA}</p>;

function RockRow({ r }: { r: RockLine }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/50 py-2 first:border-t-0">
      <span className="min-w-[200px] flex-1 font-semibold">{r.title}</span>
      {r.due && <span className="text-xs text-muted">Due {r.due}</span>}
      {r.milestones && <span className="text-xs text-muted">{r.milestones}</span>}
      <Chip status={r.status} />
    </li>
  );
}

function SeatBox({ seat }: { seat: SeatNode }) {
  return (
    <li className="report-seat">
      <div className={cx("rounded-2xl bg-white/80 px-3 py-2.5 ring-1 ring-line/60", seat.open && "border-2 border-dashed border-line bg-transparent ring-0")}>
        <div className="flex items-center gap-2">
          <span aria-hidden className={cx("inline-flex size-8 flex-none items-center justify-center rounded-full text-xs font-bold", seat.open ? "bg-cream text-muted" : "bg-ink text-gold-head")}>
            {seat.open ? "?" : seat.initials}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold">{seat.title || "Seat"}</span>
            <span className="block text-xs text-muted">{seat.open ? "Open" : seat.name}</span>
          </span>
        </div>
        {seat.responsibilities.length > 0 && (
          <ul className="m-0 mt-1.5 list-disc pl-5 text-xs">
            {seat.responsibilities.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        )}
      </div>
      {seat.children.length > 0 && (
        <ul className="report-seat-children m-0 list-none p-0">
          {seat.children.map((c) => (
            <SeatBox key={c.id} seat={c} />
          ))}
        </ul>
      )}
    </li>
  );
}

async function Report({ params }: { params: Promise<{ key: string }> }) {
  await connection();
  const { key } = await params;
  if (!isMeetingKey(key)) notFound();
  const mine = await listMyMeetings();
  if (!mine.ok) {
    return (
      <>
        <PageHeader eyebrow="L10 MEETINGS" title="Quarterly report" />
        <Card>
          <p className="m-0 text-sm">
            {mine.reason === "not-configured" ? "Sign in to see the report. It loads from the Leadership Hub database, which is not connected in this environment." : "The report could not be loaded just now. Please try again in a minute."}
          </p>
        </Card>
      </>
    );
  }
  // Same rule as the meeting page: the database only lists meetings this person may open; anything else is not found.
  const meeting = mine.meetings.find((m) => m.key === key);
  if (!meeting) notFound();
  // Only this meeting's recaps (listRecaps filters by key; the extra filter keeps it so if that ever changes).
  const [loaded, recapsResult] = await Promise.all([loadMeeting(key), listRecaps(key)]);
  const recaps = recapsResult.ok ? recapsResult.recaps.filter((r) => r.meeting_key === key) : [];
  if (!loaded.ok) {
    return (
      <Card>
        <p className="m-0 text-sm">The report could not be loaded just now. Please try again in a minute.</p>
      </Card>
    );
  }
  const doc = readDoc(loaded.loaded.doc);
  const now = new Date();
  const date = reportDate(now);
  const subtitle = `${COMPANY}, ${meeting.name} · ${date}`;
  const goals = goalsSection(doc.rocks);
  const plan = planSection(doc.vto, doc.rocks);
  const seats = seatTree(doc.seats);
  const issues = issuesSection(doc.issues, recaps);
  const metrics = metricsSection(doc);
  const recapLines = recapsSection(recaps);
  // The company pages (Leadership only) come from the Quarterly Tracker; anything it cannot give stays a placeholder.
  const trackerLoad = hasCompanyPages(key) ? await loadTracker() : null;
  // The tracker now keeps the Quarterly Tracker app's shape; these pages read it through the first shape for now
  // (the report's own pages for the new tracker come in a later update).
  const tracker = legacyView(readTrackerV2(trackerLoad?.ok ? trackerLoad.loaded.doc : null), businessDateForReport());
  const pct = goals.total ? Math.round((goals.done / goals.total) * 100) : 0;

  return (
    <div className="report flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <div className="text-xs font-bold tracking-[0.12em] text-bronze-deep">L10 MEETINGS</div>
          <h1 className="m-0 mt-1 text-[28px] leading-tight font-bold tracking-tight">Quarterly report</h1>
          <p className="m-0 text-sm text-muted">{`Built from the ${meeting.name} as it is saved now, and nothing else. Export PDF prints it landscape, one section per page.`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PrintButton />
          <Link href={`/meetings/${key}`} className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-bronze-deep hover:underline">
            {`← ${meeting.name}`}
          </Link>
        </div>
      </header>

      {/* Cover */}
      <section aria-labelledby="cover-title" className="report-sheet report-cover glass flex flex-col gap-6 p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="m-0 text-sm font-semibold text-bronze-deep">{COMPANY}</p>
            <h2 id="cover-title" className="m-0 mt-1 text-[44px] leading-none font-bold tracking-tight">
              Quarterly Report
            </h2>
            <p className="m-0 mt-2 text-lg">{`${quarterLabel(now)} Review · ${COMPANY} ${meeting.name} · ${date}`}</p>
          </div>
          <span aria-hidden className="inline-flex size-20 items-center justify-center rounded-full border-4 border-gold text-2xl font-extrabold tracking-tight">
            JBA
          </span>
        </div>
        <nav aria-label="Contents" className="self-end">
          <h3 className="m-0 mb-1 text-sm font-bold">Contents</h3>
          <ol className="m-0 grid list-decimal grid-cols-1 gap-x-8 gap-y-0.5 pl-5 text-sm sm:grid-cols-2">
            {contents(key).map((c) => (
              <li key={c.id}>
                <a href={`#${c.id}`} className="hover:underline">
                  {c.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </section>

      <Sheet id="goals" title="Goals" subtitle={subtitle}>
        <p className="m-0 text-sm font-semibold" data-testid="rocks-done">
          Quarterly Rocks: {goals.total ? `${goals.done} of ${goals.total} individual rocks done (${pct}%)` : "no individual rocks yet"}
        </p>
        <Box title="Company Rocks">{goals.company.length ? <ul className="m-0 list-none p-0">{goals.company.map((r) => <RockRow key={r.id} r={r} />)}</ul> : <Empty />}</Box>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {goals.people.map((p) => (
            <Box key={p.name} title={p.name}>
              <div className="mb-1 flex items-center gap-2">
                <span aria-hidden className="inline-flex size-8 items-center justify-center rounded-full bg-sunny text-xs font-bold">
                  {p.initials}
                </span>
                <span className="text-xs text-muted">
                  {p.rocks.filter((r) => r.status === "Done").length} of {p.rocks.length} done
                </span>
              </div>
              <ul className="m-0 list-none p-0">
                {p.rocks.map((r) => (
                  <RockRow key={r.id} r={r} />
                ))}
              </ul>
            </Box>
          ))}
        </div>
      </Sheet>

      <Sheet id="business-plan" title="Business Plan" subtitle={subtitle}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Box title="Core Values">
            {plan.coreValues.length ? (
              <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5">
                {plan.coreValues.map((c, i) => (
                  <li key={i}>
                    <b>{c.name}</b>
                    {c.desc && <span className="text-muted">: {c.desc}</span>}
                  </li>
                ))}
              </ol>
            ) : (
              <Empty />
            )}
          </Box>
          <Box title="Core Focus">
            <p className="m-0">
              <b>Purpose: </b>
              {plan.purpose || <span className="text-muted">{NO_DATA}</span>}
            </p>
            <p className="m-0 mt-1.5">
              <b>Niche: </b>
              {plan.niche || <span className="text-muted">{NO_DATA}</span>}
            </p>
          </Box>
          <Box title="10-Year Target">{plan.tenYear ? <p className="m-0">{plan.tenYear}</p> : <Empty />}</Box>
          <Box title="Marketing Strategy">{plan.marketing ? <p className="m-0 whitespace-pre-line">{plan.marketing}</p> : <Empty />}</Box>
          <Box title="3-Year Picture">{plan.threeYear.length ? <ul className="m-0 list-disc pl-5">{plan.threeYear.map((t, i) => <li key={i}>{t}</li>)}</ul> : <Empty />}</Box>
          <Box title="1-Year Goals">{plan.oneYear.length ? <ol className="m-0 list-decimal pl-5">{plan.oneYear.map((t, i) => <li key={i}>{t}</li>)}</ol> : <Empty />}</Box>
          <Box title="Quarterly Goals (Company Rocks)" className="md:col-span-2">
            {plan.quarterly.length ? <ul className="m-0 list-none p-0">{plan.quarterly.map((r) => <RockRow key={r.id} r={r} />)}</ul> : <Empty />}
          </Box>
        </div>
      </Sheet>

      <Sheet id="org-chart" title="Organizational Chart" subtitle={subtitle}>
        {seats.length ? (
          <ul className="report-seats m-0 list-none p-0" aria-label="Accountability chart">
            {seats.map((s) => (
              <SeatBox key={s.id} seat={s} />
            ))}
          </ul>
        ) : (
          <Empty />
        )}
      </Sheet>

      <Sheet id="issues" title="Issues" subtitle={subtitle}>
        <p className="m-0 text-sm" data-testid="issues-note">
          {`Open on the IDS list as of ${date}: ${issues.open} ${issues.open === 1 ? "issue" : "issues"}.`}
          {issues.solvedLast !== null && ` ${issues.solvedLast} ${issues.solvedLast === 1 ? "issue was" : "issues were"} solved at the last L10.`}
        </p>
        {issues.groups.length ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {issues.groups.map((g) => (
              <Box key={g.person} title={g.person}>
                <ol className="m-0 list-decimal pl-5">
                  {g.titles.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ol>
              </Box>
            ))}
          </div>
        ) : (
          <Empty />
        )}
        <p className="m-0 text-xs text-muted">Short-term and long-term issues are not split in the Hub yet; all open issues are listed by who added them.</p>
      </Sheet>

      <Sheet id="metrics" title="Metrics" subtitle={subtitle}>
        {metrics.owners.length ? (
          metrics.owners.map((o, i) => (
            <div key={o.owner} className="report-metrics flex flex-col gap-2">
              {/* Each owner after the first prints on its own page: repeat the section's header band there (print only). */}
              {i > 0 && (
                <div aria-hidden data-testid="report-continued" className="report-band report-continued mb-2 hidden flex-wrap items-end justify-between gap-2 border-b border-line/60 pb-3 print:flex">
                  <div>
                    <div className="text-[26px] leading-tight font-bold tracking-tight">Metrics (continued)</div>
                    <p className="m-0 text-sm text-muted">{subtitle}</p>
                  </div>
                  <span className="text-sm font-semibold text-bronze-deep">{COMPANY}</span>
                </div>
              )}
              <h3 className="m-0 text-base font-bold">{o.owner}</h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-separate border-spacing-0 text-xs" aria-label={`Scorecard: ${o.owner}`}>
                  <thead>
                    <tr className="bg-ink/90 text-gold-head">
                      <th scope="col" className="px-2 py-2 text-left font-semibold">Measurable</th>
                      {metrics.weeks.map((w) => (
                        <th key={w} scope="col" className="px-1.5 py-2 text-right font-mono font-semibold tabular-nums">
                          {w}
                        </th>
                      ))}
                      <th scope="col" className="px-2 py-2 text-right font-semibold">Goal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.rows.map((r, i) => (
                      <tr key={i} className="odd:bg-white/50">
                        <th scope="row" className="border-t border-line/50 px-2 py-1.5 text-left font-semibold">
                          {r.metric}
                        </th>
                        {r.cells.map((c, j) => (
                          <td key={j} className={cx("border-t border-line/50 px-1.5 py-1.5 text-right font-mono whitespace-nowrap tabular-nums", TONE[c.tone])}>
                            {c.text} {MARK[c.tone] && <span aria-label={c.tone === "good" ? "on goal" : "off goal"}>{MARK[c.tone]}</span>}
                          </td>
                        ))}
                        <td className="border-t border-line/50 px-2 py-1.5 text-right font-mono whitespace-nowrap">{r.goal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        ) : (
          <Empty />
        )}
      </Sheet>

      <Sheet id="recaps" title="Meeting Recaps" subtitle={subtitle}>
        {recapLines.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm" aria-label={`${meeting.name} recaps`}>
              <thead>
                <tr className="bg-ink/90 text-gold-head">
                  <th scope="col" className="px-2 py-2 text-left font-semibold">Held</th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">Length</th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">Rating</th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">Issues solved</th>
                  <th scope="col" className="px-2 py-2 text-right font-semibold">Open to-dos</th>
                  <th scope="col" className="px-2 py-2 text-left font-semibold">Cascading message</th>
                </tr>
              </thead>
              <tbody>
                {recapLines.map((r) => (
                  <tr key={r.id} className="odd:bg-white/50" data-testid="report-recap">
                    <th scope="row" className="border-t border-line/50 px-2 py-1.5 text-left font-semibold whitespace-nowrap">
                      {r.held}
                      {r.autoSaved && <span className="ml-1.5 rounded-full bg-warn px-2 py-0.5 text-[11px] font-bold text-warn-ink">Auto-saved</span>}
                    </th>
                    <td className="border-t border-line/50 px-2 py-1.5 text-right font-mono tabular-nums">{r.duration}</td>
                    <td className="border-t border-line/50 px-2 py-1.5 text-right font-mono tabular-nums">{r.rating}</td>
                    <td className="border-t border-line/50 px-2 py-1.5 text-right font-mono tabular-nums">{r.solved}</td>
                    <td className="border-t border-line/50 px-2 py-1.5 text-right font-mono tabular-nums">{r.openTodos}</td>
                    <td className="border-t border-line/50 px-2 py-1.5">{r.cascade || <span className="text-muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty />
        )}
      </Sheet>

      {hasCompanyPages(key) && NOT_TRACKED.map((t) => (
        <Sheet key={t.id} id={t.id} title={t.title} subtitle={subtitle}>
          {companyPageHasData(t.id, tracker, doc.rocks) ? (
            <CompanyPage id={t.id} tracker={tracker} rocks={doc.rocks} />
          ) : (
            <div className="report-placeholder rounded-2xl border-2 border-dashed border-line px-5 py-6" data-testid="report-placeholder">
              <p className="m-0 text-base font-bold">{NO_DATA}</p>
              <p className="m-0 mt-1 text-sm text-muted">This page of the quarterly report needs: {t.what}.</p>
            </div>
          )}
        </Sheet>
      ))}
    </div>
  );
}

/* ── Company pages from the Quarterly Tracker (Leadership report) ───────── */

const TH = "px-2 py-2 font-semibold";
const TD = "border-t border-line/50 px-2 py-1.5";
const NUM = "text-right font-mono whitespace-nowrap tabular-nums";
const pctText = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const PACE_CHIP: Record<string, string> = { ahead: "bg-ok text-ink", on: "bg-ok text-ink", behind: "bg-warn text-warn-ink" };

function Chiplet({ className, children }: { className: string; children: ReactNode }) {
  return <span className={cx("inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap", className)}>{children}</span>;
}

const liveMeasurables = (t: TrackerDoc) => t.measurables.filter((m) => !m.archived && m.name.trim());

function CompanyPage({ id, tracker, rocks }: { id: string; tracker: TrackerDoc; rocks: Rock[] }) {
  if (id === "quarterly-tracker") return <QuarterlyTrackerPage tracker={tracker} rocks={rocks} />;
  if (id === "three-year-glide") return <GlidePage tracker={tracker} />;
  if (id === "team-health") return <TeamHealthPage tracker={tracker} />;
  if (id === "annual-goals") return <AnnualGoalsPage tracker={tracker} />;
  return null;
}

function QuarterlyTrackerPage({ tracker, rocks }: { tracker: TrackerDoc; rocks: Rock[] }) {
  const list = liveMeasurables(tracker);
  const rows = rocksByQuarter(rocks, tracker.rockStandardPct).filter((r) => r.key !== "none");
  return (
    <div className="flex flex-col gap-4" data-testid="report-quarterly-tracker">
      <div className="report-box">
        <h3 className="m-0 mb-2 text-base font-bold">Measurables by quarter</h3>
        {list.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-separate border-spacing-0 text-xs" aria-label="Measurables by quarter">
              <thead>
                <tr className="bg-ink/90 text-gold-head">
                  <th scope="col" className={cx(TH, "text-left")}>Measurable</th>
                  <th scope="col" className={cx(TH, "text-right")}>Baseline</th>
                  {QUARTERS.map((q) => (
                    <th key={q} scope="col" className={cx(TH, "text-right")}>
                      {q}
                    </th>
                  ))}
                  <th scope="col" className={cx(TH, "text-right")}>Target</th>
                  <th scope="col" className={cx(TH, "text-right")}>% of goal</th>
                  <th scope="col" className={cx(TH, "text-left")}>Pace</th>
                </tr>
              </thead>
              <tbody>
                {list.map((m) => {
                  const p = pace(m);
                  return (
                    <tr key={m.id} className="odd:bg-white/50">
                      <th scope="row" className={cx(TD, "text-left font-semibold")}>
                        {m.name}
                        {m.footnote && <span className="block text-[11px] font-normal text-muted">{m.footnote}</span>}
                      </th>
                      <td className={cx(TD, NUM)}>{formatMeasure(m.baseline, m.unit) || "—"}</td>
                      {QUARTERS.map((q) => {
                        const a = m.actuals[q];
                        return (
                          <td key={q} className={cx(TD, NUM)}>
                            {a?.value != null ? formatMeasure(a.value, m.unit) : "—"}
                            {a?.asOf && <span className="block text-[10px] text-muted">{a.asOf}</span>}
                          </td>
                        );
                      })}
                      <td className={cx(TD, NUM)}>{formatMeasure(m.annualTarget, m.unit) || "—"}</td>
                      <td className={cx(TD, NUM)}>{pctText(pctOfGoal(m))}</td>
                      <td className={TD}>{p ? <Chiplet className={PACE_CHIP[p.status]}>{PACE_LABEL[p.status]}</Chiplet> : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty />
        )}
      </div>
      <div className="report-box">
        <h3 className="m-0 mb-2 text-base font-bold">{`Rock completion by quarter (standard ${tracker.rockStandardPct}%)`}</h3>
        {rows.length ? (
          <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-xs" aria-label="Rock completion by quarter">
            <thead>
              <tr className="bg-ink/90 text-gold-head">
                <th scope="col" className={cx(TH, "text-left")}>Quarter</th>
                <th scope="col" className={cx(TH, "text-right")}>Rocks done</th>
                <th scope="col" className={cx(TH, "text-right")}>Company rocks done</th>
                <th scope="col" className={cx(TH, "text-left")}>Standard</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="odd:bg-white/50">
                  <th scope="row" className={cx(TD, "text-left font-semibold")}>
                    {r.label}
                  </th>
                  <td className={cx(TD, NUM)}>{`${r.done} of ${r.total} (${r.pct}%)`}</td>
                  <td className={cx(TD, NUM)}>{r.companyTotal ? `${r.companyDone} of ${r.companyTotal}` : "—"}</td>
                  <td className={TD}>
                    <Chiplet className={r.meetsStandard ? "bg-ok text-ink" : "bg-warn text-warn-ink"}>{r.meetsStandard ? "Meets standard" : "Below standard"}</Chiplet>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : (
          <Empty />
        )}
      </div>
    </div>
  );
}

function GlidePage({ tracker }: { tracker: TrackerDoc }) {
  const rows = liveMeasurables(tracker)
    .map((m) => ({ m, g: glidePath(m) }))
    .filter((r): r is { m: Measurable; g: NonNullable<ReturnType<typeof glidePath>> } => r.g !== null);
  const years = [...new Set(rows.flatMap((r) => r.g.waypoints.map((w) => w.year)))].sort((a, b) => a - b);
  const round = (n: number) => Math.round(n * 100) / 100;
  return (
    <div className="overflow-x-auto" data-testid="report-glide">
      <table className="w-full min-w-[640px] border-separate border-spacing-0 text-xs" aria-label="3-year glide path">
        <thead>
          <tr className="bg-ink/90 text-gold-head">
            <th scope="col" className={cx(TH, "text-left")}>Measurable</th>
            <th scope="col" className={cx(TH, "text-left")}>Status</th>
            <th scope="col" className={cx(TH, "text-right")}>Baseline</th>
            {years.map((y) => (
              <th key={y} scope="col" className={cx(TH, "text-right")}>
                {`Path ${y}`}
              </th>
            ))}
            <th scope="col" className={cx(TH, "text-right")}>Latest</th>
            <th scope="col" className={cx(TH, "text-right")}>Path then</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ m, g }) => (
            <tr key={m.id} className="odd:bg-white/50">
              <th scope="row" className={cx(TD, "text-left font-semibold")}>
                {m.name}
              </th>
              <td className={TD}>{g.check ? <Chiplet className={g.check.onPath ? "bg-ok text-ink" : "bg-warn text-warn-ink"}>{glideLabel(g.check, m.unit)}</Chiplet> : "No actual yet"}</td>
              <td className={cx(TD, NUM)}>
                {formatMeasure(m.baseline, m.unit)}
                <span className="block text-[10px] text-muted">{m.baselineYear}</span>
              </td>
              {years.map((y) => {
                const w = g.waypoints.find((x) => x.year === y);
                return (
                  <td key={y} className={cx(TD, NUM)}>
                    {w ? formatMeasure(round(w.value), m.unit) : "—"}
                  </td>
                );
              })}
              <td className={cx(TD, NUM)}>
                {g.check ? formatMeasure(g.check.actual, m.unit) : "—"}
                {g.check?.asOf && <span className="block text-[10px] text-muted">{g.check.asOf}</span>}
              </td>
              <td className={cx(TD, NUM)}>{g.check ? formatMeasure(round(g.check.expected), m.unit) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 mt-2 text-xs text-muted">Each path is a straight line from the baseline to the long-term target, from the Quarterly Tracker. &ldquo;Path then&rdquo; is where the line is on the latest actual&apos;s date.</p>
    </div>
  );
}

function TeamHealthPage({ tracker }: { tracker: TrackerDoc }) {
  const latest = latestPulse(tracker.pulses)!;
  const { pulse, overall, overallChange, changes, lowest, previousDate } = latest;
  return (
    <div className="flex flex-col gap-4" data-testid="report-team-health">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="m-0 text-base font-bold">{`Pulse ${pulse.date || "(no date)"}`}</h3>
          <p className="m-0 text-xs text-muted">{previousDate ? `Changes are against the pulse of ${previousDate}.` : "The first pulse: nothing to compare with yet."}</p>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-bold tracking-wide text-muted uppercase">Overall</div>
          <div className="text-3xl font-bold" data-testid="report-health-overall">{overall === null ? "—" : `${overall}%`}</div>
          {overallChange !== null && <div className="text-xs font-semibold text-muted">{signed(overallChange, " pts")}</div>}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Box title={`Competencies (1 to ${PULSE_MAX})`}>
          <table className="w-full border-separate border-spacing-0 text-xs" aria-label="Competencies">
            <tbody>
              {COMPETENCIES.map((c) => (
                <tr key={c}>
                  <th scope="row" className={cx(TD, "text-left font-semibold")}>
                    {COMPETENCY_LABEL[c]}
                  </th>
                  <td className={cx(TD, NUM)}>{pulse.scores[c] ?? "—"}</td>
                  <td className={cx(TD, NUM, "text-muted")}>{changes[c] === null ? "" : signed(changes[c]!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Box>
        <Box title="Lowest-scoring behaviors">
          {lowest.length ? (
            <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5">
              {lowest.map((b) => (
                <li key={b.id}>
                  <b>{b.text}</b> <span className="font-mono">({b.score})</span>
                  {b.owner && <span className="text-muted">{` · ${b.owner}`}</span>}
                  {b.note && <span className="block text-xs text-muted">{b.note}</span>}
                </li>
              ))}
            </ol>
          ) : (
            <p className="m-0 text-muted">None recorded for this pulse.</p>
          )}
        </Box>
        <Box title="Notes for the facilitator" className="md:col-span-2">
          <p className="m-0 whitespace-pre-line">{pulse.facilitatorNotes || "None."}</p>
        </Box>
      </div>
      <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-xs" aria-label="Pulse history">
        <thead>
          <tr className="bg-ink/90 text-gold-head">
            <th scope="col" className={cx(TH, "text-left")}>Pulse</th>
            <th scope="col" className={cx(TH, "text-right")}>Overall</th>
            {COMPETENCIES.map((c) => (
              <th key={c} scope="col" className={cx(TH, "text-right")}>
                {COMPETENCY_LABEL[c]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pulsesByDate(tracker.pulses).map((p) => {
            const o = overallPct(p);
            return (
              <tr key={p.id} className="odd:bg-white/50">
                <th scope="row" className={cx(TD, "text-left font-semibold whitespace-nowrap")}>
                  {p.date || "(no date)"}
                </th>
                <td className={cx(TD, NUM)}>{o === null ? "—" : `${o}%`}</td>
                {COMPETENCIES.map((c) => (
                  <td key={c} className={cx(TD, NUM)}>
                    {p.scores[c] ?? "—"}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function AnnualGoalsPage({ tracker }: { tracker: TrackerDoc }) {
  const list = liveMeasurables(tracker).filter((m) => m.annualTarget !== null);
  return (
    <div className="overflow-x-auto" data-testid="report-annual-goals">
      <table className="w-full min-w-[600px] border-separate border-spacing-0 text-xs" aria-label="Annual measurables">
        <thead>
          <tr className="bg-ink/90 text-gold-head">
            <th scope="col" className={cx(TH, "text-left")}>Measurable</th>
            <th scope="col" className={cx(TH, "text-right")}>Year</th>
            <th scope="col" className={cx(TH, "text-right")}>Target</th>
            <th scope="col" className={cx(TH, "text-right")}>Latest actual</th>
            <th scope="col" className={cx(TH, "text-right")}>% of goal</th>
            <th scope="col" className={cx(TH, "text-left")}>Pace</th>
          </tr>
        </thead>
        <tbody>
          {list.map((m) => {
            const latest = QUARTERS.map((q) => ({ q, a: m.actuals[q] })).filter((x) => x.a?.value != null).at(-1);
            const p = pace(m);
            return (
              <tr key={m.id} className="odd:bg-white/50">
                <th scope="row" className={cx(TD, "text-left font-semibold")}>
                  {m.name}
                </th>
                <td className={cx(TD, NUM)}>{m.year ?? "—"}</td>
                <td className={cx(TD, NUM)}>{formatMeasure(m.annualTarget, m.unit)}</td>
                <td className={cx(TD, NUM)}>
                  {latest ? formatMeasure(latest.a!.value, m.unit) : "—"}
                  {latest && <span className="block text-[10px] text-muted">{`${latest.q}${latest.a!.asOf ? ` · ${latest.a!.asOf}` : ""}`}</span>}
                </td>
                <td className={cx(TD, NUM)}>{pctText(pctOfGoal(m))}</td>
                <td className={TD}>{p ? <Chiplet className={PACE_CHIP[p.status]}>{PACE_LABEL[p.status]}</Chiplet> : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="m-0 mt-2 text-xs text-muted">The year&apos;s targets from the Quarterly Tracker. Annual goal notes are not tracked in the Hub yet.</p>
    </div>
  );
}

