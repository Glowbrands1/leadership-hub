"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Button,
  Card,
  CardTitle,
  Eyebrow,
  KpiCard,
  Modal,
  PillTabs,
  cardClass,
  cx,
  numClass,
  tableClass,
  tableHeadClass,
} from "@/components/ui";
import {
  LEASE_BOOK,
  LEASE_DOCUMENTS,
  leaseDocumentUrl,
  type Text,
  type LeaseBookData,
  type Rating,
} from "@/lib/data/lease-book";
import {
  daysBetween,
  formatCurrency,
  formatDate,
  formatLongDate,
  toIsoDate,
} from "@/lib/format";

/* ── Data ─────────────────────────────────────────────────── */

/* ── Helpers ──────────────────────────────────────────────── */

const subscribeNever = () => () => {};

/** Today's local date as ISO, or null during server render so day counts never mismatch on hydration. */
function useToday(): string | null {
  return useSyncExternalStore(
    subscribeNever,
    () => toIsoDate(new Date()),
    () => null,
  );
}

const fmt = (iso: string | null | undefined) =>
  iso ? formatLongDate(iso) : "—";
const money2 = (n: number | null | undefined) =>
  n == null
    ? "—"
    : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const psf = (n: number) => `$${n.toFixed(2)}`;
const year = (iso: string) => Number(iso.slice(0, 4));

function dayLabel(d: number) {
  if (d < 0) return `${Math.abs(d)} days past`;
  if (d <= 60) return `${d} days`;
  const m = Math.round(d / 30.4);
  return m < 24 ? `${m} months` : `${(d / 365.25).toFixed(1)} years`;
}

type Urgency = "over" | "soon" | "mid" | "far";
const urgency = (d: number): Urgency =>
  d < 0 ? "over" : d <= 365 ? "soon" : d <= 730 ? "mid" : "far";

/** Color code for how close a notice deadline is: red past due, orange within 12 months, yellow 12–24 months, green further out. */
const URGENCY: Record<
  Urgency,
  { label: string; color: string; pill: string; card: string }
> = {
  over: {
    label: "Past due",
    color: "#c2412d",
    pill: "bg-[#fbe1dd] text-[#8f2a1d] ring-[#c2412d]/30",
    card: "bg-[#fdf0ec]/80 ring-1 ring-[#c2412d]/40",
  },
  soon: {
    label: "Due within 12 months",
    color: "#e07b00",
    pill: "bg-[#fde4c8] text-[#7f4400] ring-[#e07b00]/30",
    card: "bg-[#fff5ea]/80 ring-1 ring-[#e07b00]/30",
  },
  mid: {
    label: "Due in 1–2 years",
    color: "#d4ad1c",
    pill: "bg-[#faefc2] text-[#5f4900] ring-[#d4ad1c]/40",
    card: "",
  },
  far: {
    label: "More than 2 years out",
    color: "#2f8f57",
    pill: "bg-[#dcf0e3] text-[#1b5e37] ring-[#2f8f57]/30",
    card: "",
  },
};
/** Short status for the portfolio table, matching the colors. */
const STATUS_LABEL: Record<Urgency, string> = {
  over: "Notice past due",
  soon: "Notice soon",
  mid: "Notice in 1–2 yrs",
  far: "Active",
};
const URGENCY_PILL: Record<Urgency, string> = {
  over: URGENCY.over.pill,
  soon: URGENCY.soon.pill,
  mid: URGENCY.mid.pill,
  far: URGENCY.far.pill,
};

const RATING: Record<
  Rating,
  {
    label: string;
    meaning: string;
    color: string;
    ink: string;
    className: string;
  }
> = {
  s: {
    label: "Strong",
    meaning: "good for us",
    color: "#2f8f57",
    ink: "#1b5e37",
    className: "bg-[#dcf0e3] text-[#1b5e37] ring-[#2f8f57]/30",
  },
  f: {
    label: "Fair",
    meaning: "okay, room to improve",
    color: "#d4ad1c",
    ink: "#6b5200",
    className: "bg-[#faefc2] text-[#5f4900] ring-[#d4ad1c]/40",
  },
  w: {
    label: "Weak",
    meaning: "works against us",
    color: "#c2412d",
    ink: "#8f2a1d",
    className: "bg-[#fbe1dd] text-[#8f2a1d] ring-[#c2412d]/30",
  },
};

function Pill({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ring-1 ring-ink/10",
        className,
      )}
    >
      {children}
    </span>
  );
}

function KeyValues({ rows }: { rows: [string, Text][] }) {
  const shown = rows.filter(([, v]) => v != null && v !== "");
  return (
    <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(120px,34%)_1fr]">
      {shown.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="mt-2 text-sm text-muted sm:mt-0 sm:border-t sm:border-line/50 sm:py-2">
            {k}
          </dt>
          <dd className="m-0 min-w-0 break-words sm:border-t sm:border-line/50 sm:py-2">
            {String(v)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function List({
  items,
  marker = "var(--color-bronze)",
}: {
  items: unknown;
  marker?: string;
}) {
  const list = Array.isArray(items) ? (items as string[]) : [];
  if (list.length === 0)
    return <p className="m-0 text-sm text-muted">None noted.</p>;
  return (
    <ul className="m-0 flex list-none flex-col p-0 text-sm leading-relaxed">
      {list.map((x, i) => (
        <li
          key={i}
          className="flex gap-3 border-t border-line/40 py-2 first:border-t-0 first:pt-0"
        >
          <span
            aria-hidden
            className="mt-[0.55em] size-2 shrink-0 rounded-full"
            style={{ background: marker }}
          />
          <span className="min-w-0">{x}</span>
        </li>
      ))}
    </ul>
  );
}

const str = (v: unknown): Text =>
  v == null ? null : typeof v === "object" ? JSON.stringify(v) : (v as Text);

/* ── Lease book ───────────────────────────────────────────── */

const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "compare", label: "Compare terms" },
  { id: "rent", label: "Rent ladder" },
  { id: "files", label: "Store files" },
  { id: "docs", label: "Lease documents" },
] as const;
type View = (typeof VIEWS)[number]["id"];

export function leaseBookSummary(book: LeaseBookData, today: string) {
  const deadlines = book.order.map((k) =>
    daysBetween(today, book.stores[k].noticeDeadline),
  );
  return {
    stores: book.order.length,
    dueIn12Months: deadlines.filter((d) => d >= 0 && d <= 365).length,
    passed: deadlines.filter((d) => d < 0).length,
    monthlyRent: book.order.reduce((sum, k) => sum + book.stores[k].mo, 0),
  };
}

export function LeaseBook({ today: todayOverride }: { today?: string } = {}) {
  const liveToday = useToday();
  const today = todayOverride ?? liveToday;
  const book = LEASE_BOOK;
  const [view, setView] = useState<View>("overview");
  const [store, setStore] = useState(book.order[0]);
  const [section, setSection] = useState<Section>("summary");

  const summary = today ? leaseBookSummary(book, today) : null;
  const sqft = book.order.reduce((sum, k) => sum + book.stores[k].sf, 0);

  function openStore(k: string) {
    setStore(k);
    setSection("summary");
    setView("files");
  }

  return (
    <section aria-label="BCS Lease Book" className="flex flex-col gap-4">
      <header>
        <div className="min-w-0">
          <p className="m-0 max-w-[70ch] text-sm text-muted">
            Renewal dates, option rents and key terms for all{" "}
            {book.order.length} stores, abstracted from the lease documents on
            file. Days-left counters update to today&apos;s date. Built{" "}
            {fmt(book.builtOn)}.
          </p>
        </div>
      </header>

      <section
        aria-label="Lease book summary"
        className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-4"
      >
        <KpiCard
          label="Stores"
          value={String(book.order.length)}
          note={`${sqft.toLocaleString()} sf`}
          testId="book-stores"
        />
        <KpiCard
          label="Notices due in 12 months"
          value={summary ? String(summary.dueIn12Months) : "—"}
          testId="book-due"
        />
        <KpiCard
          label="Notice deadlines passed"
          value={summary ? String(summary.passed) : "—"}
          testId="book-passed"
        />
        <KpiCard
          label="Total monthly base rent"
          value={formatCurrency(
            book.order.reduce((s, k) => s + book.stores[k].mo, 0),
          )}
          testId="book-rent"
        />
      </section>

      <PillTabs
        tabs={VIEWS}
        value={view}
        onChange={setView}
        label="Lease book sections"
        idPrefix="book"
      />

      <div
        role="tabpanel"
        id={`book-panel-${view}`}
        aria-labelledby={`book-tab-${view}`}
        className="flex flex-col gap-4"
      >
        {view === "overview" && (
          <Overview book={book} today={today} onOpen={openStore} />
        )}
        {view === "compare" && <Compare book={book} />}
        {view === "rent" && <RentLadder book={book} />}
        {view === "files" && (
          <StoreFiles
            book={book}
            today={today}
            store={store}
            onStore={setStore}
            section={section}
            onSection={setSection}
          />
        )}
        {view === "docs" && <LeaseDocuments book={book} />}
      </div>

      <footer className="flex flex-col gap-1.5 border-t border-line/60 pt-4 text-sm text-muted">
        <p className="m-0 max-w-[90ch]">
          Source: lease agreements, amendments, extensions, commencement
          letters, assignments and estoppels in the BCS Leases folder. Most
          documents are scans and were read by OCR, so confirm figures against
          the signed originals before sending any notice.
        </p>
        <p className="m-0 max-w-[90ch]">
          Two leases (Empire, Kearney) contain confidentiality clauses. Keep
          this internal: ownership, advisors, the franchisor and lenders only.
        </p>
        <p className="m-0 max-w-[90ch]">
          This is an operating summary, not legal advice. Have counsel review
          any option exercise or amendment.
        </p>
      </footer>
    </section>
  );
}

/* ── Overview: alert, renewal calendar, term runway ───────── */

function Overview({
  book,
  today,
  onOpen,
}: {
  book: LeaseBookData;
  today: string | null;
  onOpen: (k: string) => void;
}) {
  const sorted = [...book.order].sort((a, b) =>
    book.stores[a].noticeDeadline.localeCompare(book.stores[b].noticeDeadline),
  );
  const passed = today
    ? sorted.filter(
        (k) => daysBetween(today, book.stores[k].noticeDeadline) < 0,
      )
    : [];

  return (
    <>
      {passed.map((k) => {
        const s = book.stores[k];
        return (
          <div
            key={k}
            role="alert"
            className={cx(
              cardClass,
              "flex items-start gap-3.5 border-l-4 border-l-[#c2412d] p-4",
            )}
          >
            <span
              aria-hidden
              className="mt-1.5 size-2.5 shrink-0 rounded-full bg-[#c2412d]"
            />
            <p className="m-0 text-sm">
              <b>
                {s.name} renewal notice was due {fmt(s.noticeDeadline)}.
              </b>{" "}
              The lease ends {fmt(s.exp)} unless the option was exercised in
              writing. {s.noticeNote} Next move: {s.nextAction}. If it went out,
              file the proof here; if not, extending is now the landlord&apos;s
              choice, not ours.
            </p>
          </div>
        );
      })}

      <section
        aria-label="BCS lease portfolio"
        className={cx(cardClass, "overflow-hidden")}
      >
        <div className="px-5 py-4">
          <CardTitle>Lease portfolio</CardTitle>
        </div>
        <div className="overflow-x-auto">
          <table
            className={cx(tableClass, "min-w-[980px]")}
            aria-label="BCS leases"
          >
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col">LOCATION</th>
                <th scope="col">LANDLORD</th>
                <th scope="col">START</th>
                <th scope="col">EXPIRES</th>
                <th scope="col" className={numClass}>
                  MONTHLY RENT
                </th>
                <th scope="col">NOTICE DUE</th>
                <th scope="col">STATUS</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((k) => {
                const s = book.stores[k];
                const d = today ? daysBetween(today, s.noticeDeadline) : null;
                return (
                  <tr
                    key={k}
                    tabIndex={0}
                    onClick={() => onOpen(k)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpen(k);
                      }
                    }}
                    className="cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-bronze"
                  >
                    <th scope="row">
                      {s.name}
                      <div className="text-xs font-normal text-muted">
                        {s.city}
                      </div>
                    </th>
                    <td>{s.landlord}</td>
                    <td className="font-mono whitespace-nowrap tabular-nums">
                      {formatDate(s.termStart)}
                    </td>
                    <td className="font-mono whitespace-nowrap tabular-nums">
                      {formatDate(s.exp)}
                    </td>
                    <td className={numClass}>{formatCurrency(s.mo)}</td>
                    <td className="font-mono whitespace-nowrap tabular-nums">
                      {formatDate(s.noticeDeadline)}
                    </td>
                    <td>
                      {d != null && (
                        <Pill className={URGENCY_PILL[urgency(d)]}>
                          {STATUS_LABEL[urgency(d)]}
                        </Pill>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Card>
        <CardTitle>Renewal calendar</CardTitle>
        <p className="m-0 mt-1 text-sm text-muted">
          Next notice deadline for each store, soonest first. Select a card to
          open that store&apos;s file.
        </p>
        <ul
          aria-label="Color key"
          className="m-0 mt-3 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-sm"
        >
          {(Object.keys(URGENCY) as Urgency[]).map((key) => (
            <li key={key} className="inline-flex items-center gap-2">
              <span
                aria-hidden
                className="size-3 rounded-full"
                style={{ background: URGENCY[key].color }}
              />
              {URGENCY[key].label}
            </li>
          ))}
        </ul>
        <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(270px,100%),1fr))] gap-4">
          {sorted.map((k) => {
            const s = book.stores[k];
            const d = today ? daysBetween(today, s.noticeDeadline) : null;
            const u = d == null ? "far" : urgency(d);
            return (
              <button
                key={k}
                type="button"
                onClick={() => onOpen(k)}
                className={cx(
                  "glass-tile glass-hover relative flex flex-col gap-3 overflow-hidden rounded-2xl p-5 pt-6 text-left text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze",
                  d != null && URGENCY[u].card,
                )}
              >
                {d != null && (
                  <span
                    aria-hidden
                    className="absolute inset-x-0 top-0 h-1.5"
                    style={{ background: URGENCY[u].color }}
                  />
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lg font-semibold">{s.name}</span>
                  {d != null && (
                    <Pill className={URGENCY_PILL[u]}>{dayLabel(d)}</Pill>
                  )}
                </div>
                <div>
                  <div className="text-sm text-muted">Notice deadline</div>
                  <div className="text-[22px] leading-tight font-semibold">
                    {fmt(s.noticeDeadline)}
                  </div>
                </div>
                <p className="m-0 text-sm leading-relaxed">{s.nextAction}</p>
                <dl className="m-0 mt-auto flex flex-col text-sm leading-relaxed">
                  {[
                    ["Term ends", fmt(s.exp)],
                    [
                      "Options left",
                      `${s.options.length} (to ${year(s.runway)})`,
                    ],
                    ["Monthly rent", money2(s.mo)],
                    ["Per sq ft", `${psf(s.psf)}/yr`],
                    ...(s.event ? [[s.event.label, fmt(s.event.date)]] : []),
                  ].map(([label, value]) => (
                    <div
                      key={label}
                      className="flex items-baseline justify-between gap-3 border-t border-line/50 py-1.5"
                    >
                      <dt className="text-muted">{label}</dt>
                      <dd className="m-0 text-right font-medium tabular-nums">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </button>
            );
          })}
        </div>
      </Card>

      <Card>
        <CardTitle>Term runway</CardTitle>
        <p className="m-0 mt-1 text-sm text-muted">
          Current term, remaining options and the notice deadline that keeps
          each option alive.
        </p>
        <div className="mt-4 overflow-x-auto">
          <Runway book={book} order={sorted} today={today} />
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm text-muted">
          <LegendSwatch color="var(--color-line)">Prior term</LegendSwatch>
          <LegendSwatch color="var(--color-bronze)">Current term</LegendSwatch>
          <LegendSwatch color="var(--color-gold-head)">
            Remaining options
          </LegendSwatch>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" aria-hidden>
              <path d="M6 0 12 6 6 12 0 6Z" fill="#e07b00" />
            </svg>
            Notice deadline (colored by how soon)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" aria-hidden>
              <circle
                cx="6"
                cy="6"
                r="5"
                fill="var(--color-warn)"
                stroke="var(--color-ink)"
              />
            </svg>
            Other key date
          </span>
        </div>
      </Card>
    </>
  );
}

function LegendSwatch({
  color,
  children,
}: {
  color: string;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i
        aria-hidden
        className="inline-block h-2.5 w-[18px] rounded-sm"
        style={{ background: color }}
      />
      {children}
    </span>
  );
}

function Runway({
  book,
  order,
  today,
}: {
  book: LeaseBookData;
  order: string[];
  today: string | null;
}) {
  const y0 = 2020;
  const y1 = 2044;
  const L = 118;
  const R = 16;
  const W = 1000;
  const rowH = 40;
  const top = 26;
  const H = top + order.length * rowH + 8;
  const x = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const frac = (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 31536e6;
    return L + ((y + frac - y0) / (y1 - y0)) * (W - L - R);
  };
  const years: number[] = [];
  for (let y = y0; y <= y1; y += 2) years.push(y);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Lease term timeline for ${order.length} stores`}
      className="block w-full min-w-[760px]"
    >
      {years.map((y) => {
        const X = x(`${y}-01-01`);
        return (
          <g key={y}>
            <line
              x1={X}
              x2={X}
              y1={top - 6}
              y2={H - 4}
              stroke="var(--color-line)"
              strokeOpacity={0.6}
            />
            <text
              x={X}
              y={14}
              textAnchor="middle"
              className="fill-muted font-mono text-[11px]"
            >
              {y}
            </text>
          </g>
        );
      })}
      {order.map((k, i) => {
        const s = book.stores[k];
        const cy = top + i * rowH + rowH / 2;
        const lost = today != null && daysBetween(today, s.noticeDeadline) < 0;
        const nx = x(s.noticeDeadline);
        return (
          <g key={k}>
            <text x={0} y={cy + 5} className="fill-ink text-[14px] font-bold">
              {s.name}
            </text>
            {s.opened < s.termStart && (
              <rect
                x={x(s.opened)}
                y={cy - 7}
                width={x(s.termStart) - x(s.opened)}
                height={14}
                rx={2}
                fill="var(--color-line)"
              />
            )}
            <rect
              x={x(s.termStart)}
              y={cy - 7}
              width={x(s.exp) - x(s.termStart)}
              height={14}
              rx={2}
              fill="var(--color-bronze)"
            >
              <title>{`Current term ${fmt(s.termStart)} – ${fmt(s.exp)}`}</title>
            </rect>
            {s.options.map((o) => (
              <rect
                key={o.s}
                x={x(o.s) + 1}
                y={cy - 7}
                width={x(o.e) - x(o.s) - 1}
                height={14}
                rx={2}
                fill="var(--color-gold-head)"
                opacity={lost ? 0.35 : 0.8}
                stroke={lost ? "var(--color-ink)" : undefined}
                strokeDasharray={lost ? "3 2" : undefined}
              >
                <title>{`Option ${fmt(o.s)} – ${fmt(o.e)} at ${psf(o.psf)}/sf`}</title>
              </rect>
            ))}
            <path
              d={`M${nx} ${cy - 15} l7 7 -7 7 -7 -7Z`}
              fill={
                today
                  ? URGENCY[urgency(daysBetween(today, s.noticeDeadline))].color
                  : "var(--color-ink)"
              }
              stroke="white"
              strokeWidth={1.5}
            >
              <title>{`Notice deadline ${fmt(s.noticeDeadline)}`}</title>
            </path>
            {s.event && (
              <circle
                cx={x(s.event.date)}
                cy={cy}
                r={6}
                fill="var(--color-warn)"
                stroke="var(--color-ink)"
                strokeWidth={1}
              >
                <title>{`${s.event.label} ${fmt(s.event.date)}`}</title>
              </circle>
            )}
          </g>
        );
      })}
      {today && (
        <g>
          <line
            x1={x(today)}
            x2={x(today)}
            y1={top - 8}
            y2={H - 2}
            stroke="var(--color-ink)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
          <text
            x={x(today) + 5}
            y={top - 10}
            className="fill-ink font-mono text-[11px] font-semibold"
          >
            Today
          </text>
        </g>
      )}
    </svg>
  );
}

/* ── Compare terms ────────────────────────────────────────── */

function Compare({ book }: { book: LeaseBookData }) {
  const [filter, setFilter] = useState<"all" | "gaps">("all");
  const ks = book.order;
  const max = book.dims.length * 2;
  const totals = Object.fromEntries(
    ks.map((k) => [
      k,
      book.dims.reduce((sum, dm) => sum + { s: 2, f: 1, w: 0 }[dm.r[k][0]], 0),
    ]),
  );
  const rows = book.dims.filter(
    (dm) => filter === "all" || ks.some((k) => dm.r[k][0] === "w"),
  );

  return (
    <section aria-label="Compare terms" className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-[70ch] min-w-0">
            <CardTitle>Compare terms</CardTitle>
            <p className="m-0 mt-1 text-sm leading-relaxed text-muted">
              How each lease treats the terms that matter most at renewal, one
              term per card.
            </p>
          </div>
          <PillTabs
            tabs={[
              { id: "all", label: "All terms" },
              { id: "gaps", label: "Weak spots only" },
            ]}
            value={filter}
            onChange={setFilter}
            label="Filter terms"
          />
        </div>
        <ul
          aria-label="Rating key"
          className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-sm"
        >
          {(["s", "f", "w"] as Rating[]).map((r) => (
            <li key={r} className="inline-flex items-center gap-2">
              <span
                aria-hidden
                className="size-3 rounded-full"
                style={{ background: RATING[r].color }}
              />
              {RATING[r].label}: {RATING[r].meaning}
            </li>
          ))}
        </ul>
        <div>
          <div className="mb-2 text-sm text-muted">
            Tenant score (higher is better for us, out of {max})
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(130px,100%),1fr))] gap-2">
            {[...ks]
              .sort((a, b) => totals[b] - totals[a])
              .map((k) => {
                const pct = totals[k] / max;
                return (
                  <div
                    key={k}
                    className="glass-tile flex items-baseline justify-between gap-2 rounded-xl px-3 py-2"
                  >
                    <span className="text-sm font-medium">
                      {book.stores[k].name}
                    </span>
                    <span
                      className="text-base font-semibold tabular-nums"
                      style={{
                        color:
                          pct >= 0.6
                            ? RATING.s.ink
                            : pct >= 0.4
                              ? RATING.f.ink
                              : RATING.w.ink,
                      }}
                    >
                      {totals[k]}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      </Card>

      {rows.map((dm) => (
        <Card key={dm.key} className="flex flex-col gap-4">
          <div className="min-w-0">
            <h3 className="m-0 text-lg font-semibold">{dm.label}</h3>
            <p className="m-0 mt-0.5 text-sm leading-relaxed text-muted">
              {dm.why}
            </p>
          </div>
          <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-x-6 p-0">
            {ks
              .filter((k) => filter === "all" || dm.r[k][0] === "w")
              .map((k) => {
                const [r, note] = dm.r[k];
                return (
                  <li
                    key={k}
                    className="flex items-start gap-3 border-t border-line/50 py-3"
                  >
                    <span
                      className={cx(
                        "mt-0.5 inline-flex w-16 shrink-0 justify-center rounded-full px-2 py-1 text-xs font-semibold ring-1",
                        RATING[r].className,
                      )}
                    >
                      {RATING[r].label}
                    </span>
                    <div className="min-w-0 text-sm leading-relaxed">
                      <div className="font-semibold">{book.stores[k].name}</div>
                      <div className="text-ink/80">{note}</div>
                    </div>
                  </li>
                );
              })}
          </ul>
        </Card>
      ))}

      <p className="m-0 text-sm text-muted">
        Strong / Fair / Weak is our read from the tenant&apos;s side, not a
        legal opinion. Score = strong 2, fair 1, weak 0.
      </p>
    </section>
  );
}

/* ── Lease documents ──────────────────────────────────────── */

function LeaseDocuments({ book }: { book: LeaseBookData }) {
  const [preview, setPreview] = useState<{ title: string; url: string } | null>(
    null,
  );
  const total = book.order.reduce(
    (n, k) => n + (LEASE_DOCUMENTS[k]?.length ?? 0),
    0,
  );
  const uploaded = book.order.reduce(
    (n, k) => n + (LEASE_DOCUMENTS[k]?.filter((d) => d.file).length ?? 0),
    0,
  );
  return (
    <section aria-label="Lease documents" className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-[70ch] min-w-0">
          <CardTitle>Lease documents</CardTitle>
          <p className="m-0 mt-1 text-sm leading-relaxed text-muted">
            The signed leases, amendments and supporting letters for each store.
            Select an uploaded file to preview it here.
          </p>
        </div>
        <span className="rounded-full bg-sunny px-3 py-1 text-sm font-semibold text-bronze-deep ring-1 ring-gold/40">
          {uploaded} of {total} uploaded
        </span>
      </Card>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {book.order.map((k) => {
          const s = book.stores[k];
          const docs = LEASE_DOCUMENTS[k] ?? [];
          return (
            <Card key={k} className="flex flex-col gap-3">
              <div>
                <div className="text-sm text-muted">
                  {s.city} · {docs.length}{" "}
                  {docs.length === 1 ? "file" : "files"}
                </div>
                <h3 className="m-0 text-lg font-semibold">{s.name}</h3>
              </div>
              <ul className="m-0 flex list-none flex-col p-0">
                {docs.map((d) => {
                  const url = leaseDocumentUrl(k, d);
                  return (
                    <li
                      key={d.title}
                      className="flex items-start gap-3 border-t border-line/50 py-2.5"
                    >
                      <span
                        aria-hidden
                        className={cx(
                          "mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold",
                          url
                            ? "bg-[#fbe1dd] text-[#8f2a1d]"
                            : "bg-line/50 text-muted",
                        )}
                      >
                        PDF
                      </span>
                      <div className="min-w-0 flex-1 text-sm leading-relaxed">
                        {url ? (
                          <button
                            type="button"
                            onClick={() => setPreview({ title: d.title, url })}
                            className="text-left font-semibold text-bronze-deep hover:underline focus-visible:outline-2 focus-visible:outline-bronze"
                          >
                            {d.title}
                          </button>
                        ) : (
                          <span className="font-medium">{d.title}</span>
                        )}
                        {d.note && <div className="text-muted">{d.note}</div>}
                      </div>
                      {url ? (
                        <span className="shrink-0 pt-0.5 text-xs font-semibold whitespace-nowrap text-[#1b5e37]">
                          Preview
                        </span>
                      ) : (
                        <span className="shrink-0 pt-0.5 text-xs whitespace-nowrap text-muted">
                          Not uploaded yet
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          );
        })}
      </div>

      <Modal
        wide
        open={preview !== null}
        title={preview?.title ?? ""}
        onClose={() => setPreview(null)}
        footer={
          <>
            {preview && (
              <a
                href={preview.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-bronze-deep ring-1 ring-line hover:bg-white/70"
              >
                Open in new tab
              </a>
            )}
            <Button onClick={() => setPreview(null)}>Close</Button>
          </>
        }
      >
        {preview && (
          <iframe
            src={preview.url}
            title={preview.title}
            className="h-[70vh] w-full rounded-xl border border-line bg-white"
          />
        )}
      </Modal>
    </section>
  );
}

/* ── Rent ladder ──────────────────────────────────────────── */

function RentLadder({ book }: { book: LeaseBookData }) {
  const maxP = 40;
  const pct = (a: number, b: number) => (
    <span className="text-xs text-muted">
      +{((b / a - 1) * 100).toFixed(1)}%
    </span>
  );
  const sorted = [...book.order].sort(
    (a, b) => book.stores[a].psf - book.stores[b].psf,
  );
  const totMo = book.order.reduce((sum, k) => sum + book.stores[k].mo, 0);
  const totSf = book.order.reduce((sum, k) => sum + book.stores[k].sf, 0);

  return (
    <section
      aria-label="Rent ladder"
      className={cx(cardClass, "overflow-hidden")}
    >
      <div className="px-5 py-4">
        <CardTitle>Rent ladder</CardTitle>
        <p className="m-0 mt-1 max-w-[70ch] text-sm text-muted">
          Base rent per square foot today and in each option, before CAM, taxes
          and insurance. All option rents are fixed in the leases; none reset to
          market.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table
          className={cx(tableClass, "min-w-[900px]")}
          aria-label="Rent ladder"
        >
          <thead className={tableHeadClass}>
            <tr>
              <th scope="col">STORE</th>
              <th scope="col" className={numClass}>
                SQ FT
              </th>
              <th scope="col" className={numClass}>
                RENT NOW
              </th>
              <th scope="col" className={numClass}>
                $/SF NOW
              </th>
              <th scope="col" className={numClass}>
                SCHEDULED STEP
              </th>
              <th scope="col" className={numClass}>
                OPTION 1 $/SF
              </th>
              <th scope="col" className={numClass}>
                OPTION 2 $/SF
              </th>
              <th scope="col" className={numClass}>
                ANNUAL RENT NOW
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((k) => {
              const s = book.stores[k];
              const o = s.options;
              const base = s.step ? s.step.psf : s.psf;
              return (
                <tr key={k}>
                  <th scope="row">{s.name}</th>
                  <td className={numClass}>{s.sf.toLocaleString()}</td>
                  <td className={numClass}>{money2(s.mo)}</td>
                  <td className={cx(numClass, "whitespace-nowrap")}>
                    {psf(s.psf)}
                    <span
                      aria-hidden
                      className="ml-2 inline-block h-2 rounded-sm bg-bronze align-middle"
                      style={{ width: (s.psf / maxP) * 80 }}
                    />
                  </td>
                  <td className={cx(numClass, "whitespace-nowrap")}>
                    {s.step ? (
                      <>
                        {psf(s.step.psf)}{" "}
                        <span className="text-xs text-muted">
                          {fmt(s.step.date)}
                        </span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={cx(numClass, "whitespace-nowrap")}>
                    {o[0] ? (
                      <>
                        {psf(o[0].psf)} {pct(base, o[0].psf)}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={cx(numClass, "whitespace-nowrap")}>
                    {o[1] ? (
                      <>
                        {psf(o[1].psf)} {pct(o[0].psf, o[1].psf)}
                      </>
                    ) : o[0]?.note ? (
                      <span className="text-xs text-muted">{o[0].note}</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={numClass}>{money2(s.mo * 12)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="font-semibold [&>*]:border-t [&>*]:border-line [&>*]:px-4 [&>*]:py-3 [&>*:first-child]:pl-5 [&>*:last-child]:pr-5">
              <th scope="row" className="text-left">
                Portfolio
              </th>
              <td className={numClass}>{totSf.toLocaleString()}</td>
              <td className={numClass}>{money2(totMo)}</td>
              <td colSpan={4} />
              <td className={numClass}>{money2(totMo * 12)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

/* ── Store files ──────────────────────────────────────────── */

const SECTIONS = [
  { id: "summary", label: "Summary" },
  { id: "options", label: "Options & rent" },
  { id: "costs", label: "Occupancy costs" },
  { id: "ops", label: "Operations & risk" },
  { id: "strategy", label: "Renewal strategy" },
  { id: "sources", label: "Gaps & sources" },
] as const;
type Section = (typeof SECTIONS)[number]["id"];

function Box({
  title,
  wide,
  children,
}: {
  title: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <Card
      className={cx("flex min-w-0 flex-col gap-2.5", wide && "col-span-full")}
    >
      <CardTitle>{title}</CardTitle>
      {children}
    </Card>
  );
}

const subTableClass = cx(tableClass, "text-sm [&_td]:align-top");

function StoreFiles({
  book,
  today,
  store,
  onStore,
  section,
  onSection,
}: {
  book: LeaseBookData;
  today: string | null;
  store: string;
  onStore: (k: string) => void;
  section: Section;
  onSection: (s: Section) => void;
}) {
  const s = book.stores[store];
  const a = book.abstracts[store];
  const n = a.nnn_cam ?? {};
  const d = today ? daysBetween(today, s.noticeDeadline) : null;
  const f = (key: string) => str(a[key]);

  let body: ReactNode;
  if (section === "summary") {
    body = (
      <>
        {(s.pastNote || s.event) && (
          <Card className="col-span-full flex flex-col gap-2 text-sm text-muted">
            {s.pastNote && <p className="m-0">{s.pastNote}</p>}
            {s.event && (
              <p className="m-0">
                <b className="text-ink">
                  {s.event.label} ({fmt(s.event.date)}):
                </b>{" "}
                {s.event.detail}
              </p>
            )}
          </Card>
        )}
        <Box title="Parties & premises">
          <KeyValues
            rows={[
              ["Address", f("address")],
              ["Center", f("center_name")],
              [
                "Square feet",
                typeof a.sq_ft === "number" ? a.sq_ft.toLocaleString() : null,
              ],
              ["Landlord", f("landlord_current")],
              ["Landlord history", f("landlord_history")],
              [
                "Landlord notice address",
                f("landlord_notice_address") || "Not on file",
              ],
              ["Tenant", f("tenant_entity")],
              ["Guaranty", f("guaranty_terms")],
            ]}
          />
        </Box>
        <Box title="Key dates">
          <KeyValues
            rows={[
              ["Lease signed", fmt(a.lease_date as string)],
              ["Delivery", f("delivery_date")],
              ["Opening / commencement", f("opening_or_commencement_date")],
              ["Rent commencement", f("rent_commencement_date")],
              ["Current term", f("current_term_label")],
              ["Current term ends", fmt(a.current_term_expiration as string)],
              ["Options left", f("options_remaining_count")],
              ["Holdover", f("holdover")],
            ]}
          />
        </Box>
      </>
    );
  } else if (section === "options") {
    body = (
      <>
        <Card className="col-span-full overflow-hidden p-0">
          <div className="px-5 pt-5 pb-3">
            <CardTitle>Renewal options</CardTitle>
          </div>
          <div className="overflow-x-auto">
            <table
              className={cx(subTableClass, "min-w-[720px]")}
              aria-label="Renewal options"
            >
              <thead className={tableHeadClass}>
                <tr>
                  <th scope="col">OPTION</th>
                  <th scope="col">TERM</th>
                  <th scope="col">RENT</th>
                  <th scope="col">NOTICE</th>
                </tr>
              </thead>
              <tbody>
                {(a.renewal_options ?? []).map((o) => (
                  <tr key={o.label}>
                    <th scope="row">{o.label}</th>
                    <td className="whitespace-nowrap">
                      {fmt(o.term_start)} – {fmt(o.term_end)}
                    </td>
                    <td>{o.rent_detail}</td>
                    <td>
                      {o.notice_window}
                      <br />
                      <b>{o.notice_deadline}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card className="col-span-full overflow-hidden p-0">
          <div className="px-5 pt-5 pb-3">
            <CardTitle>Rent schedule</CardTitle>
            <p className="m-0 mt-1 text-sm text-muted">
              {f("escalation_summary")}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table
              className={cx(subTableClass, "min-w-[720px]")}
              aria-label="Rent schedule"
            >
              <thead className={tableHeadClass}>
                <tr>
                  <th scope="col">PERIOD</th>
                  <th scope="col" className={numClass}>
                    MONTHLY
                  </th>
                  <th scope="col" className={numClass}>
                    ANNUAL
                  </th>
                  <th scope="col" className={numClass}>
                    $/SF/YR
                  </th>
                  <th scope="col">NOTE</th>
                </tr>
              </thead>
              <tbody>
                {(a.rent_schedule ?? []).map((r) => (
                  <tr key={r.period_start}>
                    <td className="whitespace-nowrap">
                      {fmt(r.period_start)} – {fmt(r.period_end)}
                    </td>
                    <td className={numClass}>{money2(r.monthly)}</td>
                    <td className={numClass}>{money2(r.annual)}</td>
                    <td className={numClass}>
                      {r.psf_annual != null ? psf(Number(r.psf_annual)) : "—"}
                    </td>
                    <td>{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </>
    );
  } else if (section === "costs") {
    body = (
      <>
        <Box title="CAM, taxes & insurance">
          <KeyValues
            rows={[
              ["Structure", n.structure],
              ["CAM estimate", n.cam_estimate],
              ["CAM cap", n.cam_cap],
              ["Admin fee", n.admin_fee],
              ["Taxes", n.taxes],
              ["Insurance", n.insurance],
              ["Audit rights", n.audit_rights],
              ["Reconciliation", n.reconciliation],
              ["Excluded items", n.excluded_items],
            ]}
          />
        </Box>
        <Box title="Other money terms">
          <KeyValues
            rows={[
              ["Percentage rent", f("percentage_rent")],
              ["Security deposit", f("security_deposit")],
              ["TI allowance", f("tenant_improvement_allowance")],
              ["Free rent", f("free_rent")],
              ["Late fees", f("late_fees")],
            ]}
          />
        </Box>
      </>
    );
  } else if (section === "ops") {
    body = (
      <>
        <Box title="Use & operations">
          <KeyValues
            rows={[
              ["Use clause", f("use_clause")],
              ["Exclusive", f("exclusive_use")],
              ["Restrictions", f("prohibited_uses_restrictions")],
              ["Co-tenancy", f("co_tenancy") || "None"],
              ["Radius", f("radius_restriction")],
              ["Operating covenant", f("go_dark_continuous_operation")],
              ["Hours", f("operating_hours")],
              ["Signage", f("signage")],
            ]}
          />
        </Box>
        <Box title="Building & risk">
          <KeyValues
            rows={[
              ["Repairs", f("maintenance_repairs")],
              ["HVAC", f("hvac")],
              ["Insurance required", f("insurance_requirements")],
              ["Default & cure", f("default_cure_periods")],
              ["Relocation", f("relocation_right")],
              ["Early termination", f("kick_out_or_early_termination")],
            ]}
          />
        </Box>
        <Box title="Transfers & franchisor" wide>
          <KeyValues
            rows={[
              ["Assignment / subletting", f("assignment_subletting")],
              [
                "First refusal / offer",
                f("right_of_first_refusal_or_offer") || "None",
              ],
              ["Landlord sale / financing", f("landlord_sale_or_financing")],
              ["Franchisor rider", f("franchisor_rider")],
            ]}
          />
        </Box>
      </>
    );
  } else if (section === "strategy") {
    body = (
      <>
        <Box title="Asks for the next renewal" wide>
          <List items={a.renewal_negotiation_levers} />
        </Box>
        <Box title="Working for us">
          <List items={a.tenant_favorable_terms} marker="#2f8f57" />
        </Box>
        <Box title="Working against us">
          <List items={a.landlord_favorable_terms} marker="#c2412d" />
        </Box>
        <Box title="Other notable terms" wide>
          <List items={a.other_notable} />
        </Box>
      </>
    );
  } else {
    body = (
      <>
        <Box title="Gaps & document issues" wide>
          <List items={a.data_quality_notes} />
        </Box>
        <Card className="col-span-full overflow-hidden p-0">
          <div className="px-5 pt-5 pb-3">
            <CardTitle>Where each fact comes from</CardTitle>
          </div>
          <div className="overflow-x-auto">
            <table
              className={cx(subTableClass, "min-w-[720px]")}
              aria-label="Sources"
            >
              <thead className={tableHeadClass}>
                <tr>
                  <th scope="col">FACT</th>
                  <th scope="col">DOCUMENT</th>
                  <th scope="col">PAGE / SECTION</th>
                </tr>
              </thead>
              <tbody>
                {(a.sources ?? []).map((x, i) => (
                  <tr key={i}>
                    <td>{x.fact}</td>
                    <td>{x.doc}</td>
                    <td>{x.page_or_section}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      <PillTabs
        tabs={book.order.map((k) => ({ id: k, label: book.stores[k].name }))}
        value={store}
        onChange={onStore}
        label="Store"
      />

      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <Eyebrow>
              {s.city.toUpperCase()} · {s.center.toUpperCase()}
            </Eyebrow>
            <h3 className="m-0 mt-1 text-[22px] leading-tight font-bold tracking-tight">
              {s.name}
            </h3>
          </div>
          {d != null && (
            <Pill className={URGENCY_PILL[urgency(d)]}>
              {d < 0
                ? "Notice deadline passed"
                : `Notice due in ${dayLabel(d)}`}
            </Pill>
          )}
        </div>
        <p className="m-0 text-sm">
          <b>Next move:</b> {s.nextAction}. {s.noticeNote}
        </p>
      </Card>

      <PillTabs
        tabs={SECTIONS}
        value={section}
        onChange={onSection}
        label="Lease section"
        idPrefix="book-section"
      />

      <div
        role="tabpanel"
        id={`book-section-panel-${section}`}
        aria-labelledby={`book-section-tab-${section}`}
        className="grid grid-cols-1 gap-4 xl:grid-cols-2"
      >
        {body}
      </div>
    </>
  );
}
