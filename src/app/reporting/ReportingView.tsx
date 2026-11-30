"use client";

import Link from "next/link";
import { useRef } from "react";
import { Badge, Button, Card, CardTitle, PageHeader, cardClass, cx, tableHeadClass } from "@/components/ui";
import { formatDate, formatLongDate } from "@/lib/format";
import { centralDate } from "@/lib/meetings/when";
import {
  COMP_SHEETS, STALE_AFTER_DAYS, TAB_FAMILY, TAB_LABEL, compStemLabel, compSheetsPresent, compStems, compTable, daysOld, pickCompSheet, formatValue, salesTable, spaTable,
  type CompRow, type CompSheet, type Rejection, type ReportingTab, type SalesRow, type SpaRow, type StatusRow, type Table,
} from "@/lib/reporting/view-model";

export interface ReportingViewProps {
  tab: ReportingTab;
  status: StatusRow[];
  dates: string[];
  asOf: string | null;
  rows: CompRow[] | SalesRow[] | SpaRow[];
  rejections: Rejection[];
  receivedAt: string | null;
  /** The sheet asked for (null = none asked): the view shows it if it has rows for this date, otherwise the first sheet that does. */
  sheet: CompSheet | null;
  stem: string | null;
  company: string | null;
  todayIso: string;
  /** Set for synthetic fixture data, so nobody mistakes it for real figures. */
  synthetic?: boolean;
}

const TABS: ReportingTab[] = ["comp", "sales", "spa"];
const FAILURE_TEXT: Record<string, string> = {
  unknown_metric: "a column the hub does not know yet", no_mapped_salons: "no salon in the file is in the mapping", bad_rows: "the file's layout changed",
  duplicate_rows: "the same figure appeared twice", bad_descriptor: "unexpected descriptor columns", family_not_supported: "this report is not switched on",
};

function href(tab: ReportingTab, extra: Record<string, string | null> = {}) {
  const q = new URLSearchParams({ tab });
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return `/reporting?${q.toString()}`;
}

export function ReportingView(props: ReportingViewProps) {
  const { tab, status, asOf, rejections, receivedAt, company, todayIso } = props;
  const family = TAB_FAMILY[tab];
  const familyStatus = status.find((s) => s.family === family);
  const compRows = props.rows as CompRow[];
  const sheet = pickCompSheet(compRows, props.sheet);
  const sheetsPresent = compSheetsPresent(compRows);
  const sheetFellBack = tab === "comp" && props.sheet !== null && props.sheet !== sheet;
  const stems = tab === "comp" ? compStems(sheet, compRows) : [];
  const stem = tab === "comp" ? (props.stem && stems.includes(props.stem) ? props.stem : stems[0] ?? "total_revenue") : null;
  const table: Table =
    tab === "comp" ? compTable(compRows, sheet, stem!, company)
    : tab === "sales" ? salesTable(props.rows as SalesRow[], company)
    : spaTable(props.rows as SpaRow[], company);
  const age = asOf ? daysOld(asOf, todayIso) : null;
  const stale = age !== null && age > STALE_AFTER_DAYS[tab];
  // Roster salons with no company are skipped by the Spa parser; they are counted so nothing disappears silently.
  const skippedBlank = tab === "spa" ? familyStatus?.skipped_blank_company ?? 0 : 0;
  const notShown = rejections.length + skippedBlank;

  return (
    <>
      <PageHeader eyebrow="REPORTING" title="Reporting" />
      {props.synthetic && (
        <p role="note" className={cx(cardClass, "m-0 border-l-4 border-l-bronze p-3 text-sm")} data-testid="synthetic-banner">
          Synthetic example data for checking the layout. These are not real figures.
        </p>
      )}
      <nav aria-label="Reports" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link key={t} href={href(t)} aria-current={t === tab ? "page" : undefined}
            className={cx("min-h-11 rounded-lg border border-line px-4 py-2.5 text-sm font-semibold", t === tab ? "bg-ink text-white" : "bg-white hover:text-bronze")}>
            {TAB_LABEL[t]}
          </Link>
        ))}
      </nav>

      {!asOf || table.rows.length === 0 && table.summary.length === 0 && !company ? (
        <NoData label={TAB_LABEL[tab]} status={familyStatus} />
      ) : (
        <>
          <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 p-4" aria-label="Report details">
            <span className="text-sm" data-testid="as-of"><strong>As of {formatLongDate(asOf)}</strong></span>
            {receivedAt && centralDate(receivedAt) && <span className="text-sm text-muted">Received {formatDate(centralDate(receivedAt))}</span>}
            {stale && <Badge tone="warn" data-testid="stale">May be out of date: {age} days old</Badge>}
            <span className="text-sm" data-testid="not-shown">Salons not shown: {notShown}{notShown > 0 ? " (not in mapping)" : ""}</span>
          </Card>

          <form method="get" action="/reporting" className="flex flex-wrap items-end gap-3" aria-label="Filters">
            <input type="hidden" name="tab" value={tab} />
            {props.dates.length > 1 && (
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted">Report date
                <select name="date" defaultValue={asOf} className="min-h-11 rounded-lg border border-line bg-white px-3 text-sm text-ink">
                  {props.dates.map((d) => <option key={d} value={d}>{formatDate(d)}</option>)}
                </select>
              </label>
            )}
            {tab === "comp" && (
              <>
                <label className="flex flex-col gap-1 text-xs font-semibold text-muted">Sheet
                  <select name="sheet" defaultValue={sheet} className="min-h-11 rounded-lg border border-line bg-white px-3 text-sm text-ink">
                    {COMP_SHEETS.filter((s) => sheetsPresent.length === 0 || sheetsPresent.includes(s.value)).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold text-muted">Measure
                  <select name="stem" defaultValue={stem ?? ""} className="min-h-11 rounded-lg border border-line bg-white px-3 text-sm text-ink">
                    {stems.map((s) => <option key={s} value={s}>{compStemLabel(s)}</option>)}
                  </select>
                </label>
              </>
            )}
            {table.companies.length > 0 && (
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted">Company
                <select name="company" defaultValue={company ?? ""} className="min-h-11 rounded-lg border border-line bg-white px-3 text-sm text-ink">
                  <option value="">All companies</option>
                  {table.companies.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            )}
            <button type="submit" className="min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-white">Apply</button>
          </form>

          {sheetFellBack && (
            <p role="status" className="m-0 text-[13px] text-muted" data-testid="sheet-fallback">
              There are no {COMP_SHEETS.find((s) => s.value === props.sheet)?.label.toLowerCase()} figures for this date, so the {COMP_SHEETS.find((s) => s.value === sheet)?.label.toLowerCase()} sheet is shown.
            </p>
          )}

          {table.rows.length === 0 ? (
            <section aria-label={`${TAB_LABEL[tab]} by salon`} className={cardClass}>
              <p className="m-0 p-5 text-sm" data-testid="no-rows">No mapped salons for this selection.</p>
            </section>
          ) : (
            <DataTable label={`${TAB_LABEL[tab]} by salon`} table={table} caption={`${TAB_LABEL[tab]} by salon${tab === "comp" ? `, ${compStemLabel(stem!)}` : ""}`} />
          )}

          {table.summary.length > 0 && (
            <Card aria-label="Averages">
              <CardTitle>Averages per salon</CardTitle>
              <p className="mb-3 mt-1 text-[13px] text-muted">These rows are averages across the salons in the report, not totals, and are not filtered by company.</p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-sm" data-testid="summary-table">
                  <thead><tr className="text-left text-xs text-muted"><th scope="col" className="py-1 pr-3">Group</th><th scope="col" className="py-1 pr-3">Salons</th>
                    {table.columns.filter((c) => c.sub === "Month to Date").map((c) => <th key={c.key} scope="col" className="py-1 pr-3 text-right">{c.label} (MTD)</th>)}</tr></thead>
                  <tbody>{table.summary.map((s) => (
                    <tr key={s.key} className="border-t border-line"><th scope="row" className="py-1.5 pr-3 text-left font-semibold">{s.label}</th><td className="py-1.5 pr-3 font-mono">{s.salonCount}</td>
                      {table.columns.map((c, i) => c.sub === "Month to Date" && <td key={c.key} className="py-1.5 pr-3 text-right font-mono">{formatValue(s.cells[i], c.unit)}</td>)}</tr>
                  ))}</tbody>
                </table>
              </div>
            </Card>
          )}

          {notShown > 0 && (
            <details className={cx(cardClass, "p-4")} data-testid="not-in-mapping">
              <summary className="cursor-pointer text-sm font-semibold">{notShown} {notShown === 1 ? "salon is" : "salons are"} in the report but not shown</summary>
              <p className="mb-2 mt-2 text-[13px] text-muted">Each one needs a row in the salon mapping (or, for a roster salon with no company, a company in the report) before its figures can appear. Nothing is guessed.</p>
              <ul className="m-0 list-none p-0 text-sm">
                {skippedBlank > 0 && <li data-testid="skipped-blank" className="flex justify-between gap-4 border-t border-line py-1.5"><span>Roster salons with no company (skipped)</span><span className="font-mono text-muted">{skippedBlank} {skippedBlank === 1 ? "salon" : "salons"}</span></li>}
                {rejections.map((r) => <li key={r.identifier} className="flex justify-between gap-4 border-t border-line py-1.5"><span>{r.identifier}</span><span className="font-mono text-muted">{r.row_count} figures</span></li>)}
              </ul>
            </details>
          )}

          {familyStatus?.last_failure_reason && (!familyStatus.last_success_at || (familyStatus.last_failure_at ?? "") > familyStatus.last_success_at) && (
            <p role="status" className="m-0 text-[13px] text-muted" data-testid="last-failure">
              The latest delivery was refused: {FAILURE_TEXT[familyStatus.last_failure_reason] ?? "see the reporting status"}. The figures above are from the previous report.
            </p>
          )}
        </>
      )}
    </>
  );
}

function NoData({ label, status }: { label: string; status?: StatusRow }) {
  const off = status && !status.enabled;
  return (
    <Card data-testid="no-data">
      <CardTitle>{off ? `${label} is not switched on` : `No ${label} report has arrived yet`}</CardTitle>
      <p className="mb-0 mt-2 text-sm text-muted">
        {off ? "This report is not being collected." : "When the next report email is received and its salons are in the mapping, the figures appear here."}
        {status?.last_failure_reason && !off ? ` The last delivery was refused: ${FAILURE_TEXT[status.last_failure_reason] ?? "see the reporting status"}.` : ""}
      </p>
    </Card>
  );
}

/**
 * The table scrolls inside a box no taller than the window, so its sideways scrollbar is always on screen (not only
 * once you reach the bottom of the page); the header rows and the Salon column stay put while it scrolls, and
 * "Earlier columns" / "Later columns" move it sideways for mouse users without a trackpad. Same pattern as the
 * meetings scorecard.
 */
function DataTable({ label, table, caption }: { label: string; table: Table; caption: string }) {
  const box = useRef<HTMLDivElement>(null);
  const slide = (dir: 1 | -1) => {
    const el = box.current;
    if (!el) return;
    const left = dir * Math.max(240, Math.round(el.clientWidth * 0.6));
    if (typeof el.scrollBy === "function") el.scrollBy({ left, behavior: "smooth" });
    else el.scrollLeft += left;
  };
  const groups: { label: string; span: number }[] = [];
  for (const c of table.columns) {
    const last = groups[groups.length - 1];
    if (c.sub && last?.label === c.label) last.span += 1; else groups.push({ label: c.label, span: c.sub ? 1 : 1 });
  }
  const hasSub = table.columns.some((c) => c.sub);
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-end gap-2 print:hidden">
        <Button variant="outline" aria-label="Scroll table left" onClick={() => slide(-1)}>← Scroll left</Button>
        <Button variant="outline" aria-label="Scroll table right" onClick={() => slide(1)}>Scroll right →</Button>
      </div>
    <div ref={box} tabIndex={0} aria-label={`${label}, scrolls sideways`} className={cx(cardClass, "max-h-[calc(100dvh-7rem)] max-w-full overflow-auto overscroll-x-contain print:max-h-none print:overflow-visible")} data-testid="data-table-scroll">
    <table className="w-full border-separate border-spacing-0 text-sm" style={{ minWidth: `${Math.max(640, 180 + table.columns.length * 118)}px` }} data-testid="data-table">
      <caption className="sr-only">{caption}</caption>
      <thead className={cx(tableHeadClass, "sticky top-0 z-20")}>
        <tr>
          <th scope="col" rowSpan={hasSub ? 2 : 1} className="sticky left-0 z-10 bg-ink px-4 py-3 text-left">SALON</th>
          <th scope="col" rowSpan={hasSub ? 2 : 1} className="px-3 py-3 text-left">COMPANY</th>
          {hasSub ? groups.map((g) => <th key={g.label} scope="colgroup" colSpan={g.span} className="px-3 py-2 text-right">{g.label}</th>)
            : table.columns.map((c) => <th key={c.key} scope="col" className="px-3 py-3 text-right">{c.label}</th>)}
        </tr>
        {hasSub && <tr>{table.columns.map((c) => <th key={c.key} scope="col" className="px-3 pb-2 text-right text-[11px] font-medium">{c.sub}</th>)}</tr>}
      </thead>
      <tbody>
        {table.rows.map((r) => (
          <tr key={r.key}>
            <th scope="row" className="sticky left-0 z-10 border-t border-line bg-white px-4 py-2 text-left font-semibold">{r.name}</th>
            <td className="border-t border-line px-3 py-2 text-muted">{r.company ?? "—"}</td>
            {table.columns.map((c, i) => <td key={c.key} className="border-t border-line px-3 py-2 text-right font-mono">{formatValue(r.cells[i], c.unit)}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
    </section>
  );
}
