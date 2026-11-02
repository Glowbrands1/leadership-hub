import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { Card, PageHeader } from "@/components/ui";

/** Joins class names. (ui.tsx's cx is a client function, which a server component cannot call.) */
const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");
import { PrintButton } from "../_components/PrintButton";
import { readDoc } from "@/lib/meetings/doc";
import type { CellTone } from "@/lib/meetings/doc";
import { listMyMeetings, listRecaps, loadMeeting } from "@/lib/meetings/data.server";
import {
  NOT_TRACKED,
  NO_DATA,
  contents,
  goalsSection,
  issuesSection,
  metricsSection,
  planSection,
  quarterLabel,
  reportDate,
  seatTree,
  type RockLine,
  type SeatNode,
  type StatusWord,
} from "@/lib/meetings/report";
import "./report.css";

export const metadata: Metadata = { title: "Quarterly report" };

const REPORT_MEETING = "leadership";
const COMPANY = "JB & Associates";

export default function ReportPage() {
  return (
    <Suspense fallback={<p className="m-0 text-sm text-muted">Loading the report…</p>}>
      <Report />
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

async function Report() {
  await connection();
  const mine = await listMyMeetings();
  const meeting = mine.ok ? mine.meetings.find((m) => m.key === REPORT_MEETING) : undefined;
  if (!mine.ok || !meeting) {
    return (
      <>
        <PageHeader eyebrow="L10 MEETINGS" title="Quarterly report" />
        <Card>
          <p className="m-0 text-sm">
            {!mine.ok && mine.reason === "not-configured"
              ? "Sign in to see the report. It loads from the Leadership Hub database, which is not connected in this environment."
              : "The quarterly report is built from the Leadership L10, which you do not have access to."}
          </p>
        </Card>
      </>
    );
  }
  const [loaded, recaps] = await Promise.all([loadMeeting(REPORT_MEETING), listRecaps(REPORT_MEETING)]);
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
  const subtitle = `${COMPANY}, Leadership Team L10 · ${date}`;
  const goals = goalsSection(doc.rocks);
  const plan = planSection(doc.vto, doc.rocks);
  const seats = seatTree(doc.seats);
  const issues = issuesSection(doc.issues, recaps.ok ? recaps.recaps : []);
  const metrics = metricsSection(doc);
  const pct = goals.total ? Math.round((goals.done / goals.total) * 100) : 0;

  return (
    <div className="report flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <div className="text-xs font-bold tracking-[0.12em] text-bronze-deep">L10 MEETINGS</div>
          <h1 className="m-0 mt-1 text-[28px] leading-tight font-bold tracking-tight">Quarterly report</h1>
          <p className="m-0 text-sm text-muted">Built from the Leadership L10 as it is saved now. Export PDF prints it landscape, one section per page.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PrintButton />
          <Link href="/meetings/leadership" className="text-[13px] font-semibold text-bronze-deep hover:underline">
            ← Leadership L10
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
            <p className="m-0 mt-2 text-lg">{`${quarterLabel(now)} Review · ${COMPANY} Leadership Team L10 · ${date}`}</p>
          </div>
          <span aria-hidden className="inline-flex size-20 items-center justify-center rounded-full border-4 border-gold text-2xl font-extrabold tracking-tight">
            JBA
          </span>
        </div>
        <nav aria-label="Contents" className="self-end">
          <h3 className="m-0 mb-1 text-sm font-bold">Contents</h3>
          <ol className="m-0 grid list-decimal grid-cols-1 gap-x-8 gap-y-0.5 pl-5 text-sm sm:grid-cols-2">
            {contents().map((c) => (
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
          metrics.owners.map((o) => (
            <div key={o.owner} className="report-metrics flex flex-col gap-2">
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

      {NOT_TRACKED.map((t) => (
        <Sheet key={t.id} id={t.id} title={t.title} subtitle={subtitle}>
          <div className="report-placeholder rounded-2xl border-2 border-dashed border-line px-5 py-6" data-testid="report-placeholder">
            <p className="m-0 text-base font-bold">{NO_DATA}</p>
            <p className="m-0 mt-1 text-sm text-muted">This page of the quarterly report needs: {t.what}.</p>
          </div>
        </Sheet>
      ))}
    </div>
  );
}
