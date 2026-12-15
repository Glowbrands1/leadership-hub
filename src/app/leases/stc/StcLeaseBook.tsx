"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Card, CardTitle, KpiCard, PillTabs, cardClass, cx, tableClass, tableHeadClass } from "@/components/ui";
import { daysTo, fmtDate, optionsShort, salonsByState, STATES } from "@/lib/salon/calc";
import { indexDiscrepancies } from "@/lib/salon/discrepancies";
import { liveGaps } from "@/lib/salon/live-gaps";
import Link from "next/link";
import type { LeaseBookData } from "@/lib/data/lease-book";
import { COMPANY_LOCATIONS } from "@/lib/data/company-locations";
import { bcsLeaseHref, STC_LEASE_PATH, viewHref } from "@/lib/salon/navigation";
import type { Lease, Salon } from "@/lib/salon/types";
import { EditToggle } from "@/app/salon/_details/edit-ui";
import { StcActionsBillbacks, StcLeaseFlags, StcLeaseTerms } from "@/app/salon/_details/portfolio-panels";
import { LeaseDocsPanel, LeasePanel } from "@/app/salon/_details/salon-panels";
import { SalonCtxProvider, type SalonCtx } from "@/app/salon/_details/SalonDetailsApp";
import type { GatedSalonData } from "@/app/salon/_details/SalonDetailsRoute";
import { LegendSwatch, Pill, URGENCY, URGENCY_PILL, dayLabel, urgency, type Urgency } from "../LeaseBook";

/**
 * The Sun Tan City Lease Book (Leases → STC Lease Book), set up the same way as the BCS Lease Book: summary figures,
 * then Overview (lease portfolio, renewal calendar, term runway), the terms across the portfolio, and each salon's file.
 * The STC leases come from the Salon Details dataset (the Lease Portfolio Master import); each salon's lease and documents
 * are the same panels, and the same edit controls, that were the Lease and Documents tabs of Salon Details.
 */
const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "terms", label: "HVAC & CAM terms" },
  { id: "actions", label: "Actions & billbacks" },
  { id: "files", label: "Store files" },
  { id: "docs", label: "Lease documents" },
] as const;
type View = (typeof VIEWS)[number]["id"];
const isView = (v: string | null): v is View => VIEWS.some((x) => x.id === v);

const EDIT_HINT =
  "Use the pencil beside a value. Editable here: each salon's lease and its documents list (Store files), uploaded files (Lease documents), and the action and billback registers.";

interface Row {
  s: Salon;
  L: Lease;
  /** Days to the term's end. */
  dExp: number | null;
  /** The next date that matters: the notice deadline while an option remains, else the end of the term. */
  key: string;
  keyIsNotice: boolean;
  dKey: number | null;
}

function leaseRows(salons: Salon[], leases: Record<string, Lease>, today: string): Row[] {
  return salons
    .filter((s) => leases[s.code])
    .map((s) => {
      const L = leases[s.code];
      const keyIsNotice = !!L.noticeDeadline;
      const key = L.noticeDeadline || L.expires;
      return { s, L, dExp: daysTo(L.expires, today), key, keyIsNotice, dKey: daysTo(key, today) };
    })
    .sort((a, b) => (a.key || "9999").localeCompare(b.key || "9999"));
}

/** bcsBook: the BCS Lease Book as the BCS page reads it (latest approved version), shown under the STC portfolio on Overview. */
export function StcLeaseBook({ data: rawData, today, sample, canEdit, isAdmin, filesEnabled, names, bcsBook }: GatedSalonData & { bcsBook?: LeaseBookData }) {
  const live = useMemo(() => liveGaps(rawData), [rawData]);
  const data = live.data;
  const disc = useMemo(() => indexDiscrepancies(data.HUB?.discrepancies ?? []), [data]);
  const salons = useMemo(() => salonsByState(data).filter((s) => data.LEASES[s.code]), [data]);
  const rows = useMemo(() => leaseRows(salons, data.LEASES, today), [salons, data, today]);
  const router = useRouter();
  const params = useSearchParams();

  const [view, setView] = useState<View>(() => {
    const v = params.get("view");
    if (isView(v)) return v;
    return params.get("salon") && data.LEASES[params.get("salon")!] ? "files" : "overview";
  });
  const [salon, setSalon] = useState<string>(() => {
    const c = params.get("salon");
    return c && data.LEASES[c] ? c : (salons[0]?.code ?? "");
  });
  const [editMode, setEditMode] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the address bar in step, so a salon's lease can be linked to and survives a reload.
  useEffect(() => {
    const sp = new URLSearchParams();
    if (view !== "overview") sp.set("view", view);
    if (view === "files" || view === "docs") sp.set("salon", salon);
    const q = sp.toString();
    const href = q ? `${STC_LEASE_PATH}?${q}` : STC_LEASE_PATH;
    if (href !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, "", href);
  }, [view, salon]);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const open = (code: string, v: "files" | "docs" = "files") => {
    setSalon(code);
    setView(v);
    window.scrollTo({ top: 0 });
  };
  const copy = useCallback((value: string) => {
    const show = (t: string) => {
      setToastText(t);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToastText(null), 1600);
    };
    (navigator.clipboard?.writeText(value) ?? Promise.reject()).then(
      () => show("Copied"),
      () => show(value),
    );
  }, []);

  const ctx: SalonCtx = {
    data,
    today,
    disc,
    current: salon,
    room: null,
    // Lease links stay in this book; anything else (HVAC, floor plan, data gaps) is in Salon Details.
    openSalon: (code, tab) => {
      if (!tab || tab === "lease") return open(code, "files");
      if (tab === "docs") return open(code, "docs");
      router.push(viewHref("/salon", { salon: code, tab }));
    },
    setTab: () => {},
    showRoom: () => {},
    goRoom: () => {},
    copy,
    sample,
    gapItems: live.items,
    canEdit,
    isAdmin: canEdit && isAdmin,
    filesEnabled,
    editMode: canEdit && editMode,
    setEditMode,
    names,
  };

  const within12 = (d: number | null) => d != null && d >= 0 && d <= 365;
  const s = data.SALONS[salon];

  return (
    <SalonCtxProvider value={ctx}>
      <section aria-label="STC Lease Book" className="flex flex-col gap-4" data-testid="stc-lease-book" data-sample={sample || undefined}>
        <p className="m-0 max-w-[75ch] text-sm text-muted">
          Expirations, renewal options, notice dates, HVAC and CAM terms for all {rows.length} Sun Tan City salons with a lease on file
          {sample ? ", from fictional sample data" : `, from ${data.LEASE_META.source || "the Lease Portfolio Master"}`}. Days-left counters update to today&apos;s date.
        </p>

        <section aria-label="Lease book summary" className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] sm:gap-4">
          <KpiCard label="Salons" value={String(rows.length)} note="leases on file" testId="stc-salons" />
          <KpiCard label="Expiring within 12 months" value={String(rows.filter((r) => r.dExp != null && r.dExp <= 365).length)} testId="stc-expiring" />
          <KpiCard label="Notices due in 12 months" value={String(rows.filter((r) => r.keyIsNotice && within12(r.dKey)).length)} testId="stc-due" />
          <KpiCard label="No option remaining" value={String(rows.filter((r) => /^None/i.test(r.L.options || "")).length)} testId="stc-no-option" />
        </section>

        <PillTabs tabs={VIEWS} value={view} onChange={setView} label="Lease book sections" idPrefix="stc" />

        <div role="tabpanel" id={`stc-panel-${view}`} aria-labelledby={`stc-tab-${view}`} className="flex flex-col gap-4">
          {view === "overview" && (
            <>
              <Overview rows={rows} today={today} onOpen={(c) => open(c)} />
              {bcsBook ? <BcsLeases book={bcsBook} today={today} onOpen={(k) => router.push(bcsLeaseHref(k))} /> : null}
            </>
          )}
          {view === "terms" && (
            <div className="stc">
              <StcLeaseTerms />
            </div>
          )}
          {view === "actions" && (
            <div className="stc">
              <EditToggle hint={EDIT_HINT} />
              <StcActionsBillbacks />
            </div>
          )}
          {(view === "files" || view === "docs") && (
            <>
              <SalonPicker salons={salons} value={salon} onChange={setSalon} />
              {s ? (
                <div className="stc" data-testid={view === "files" ? "stc-lease-file" : "stc-lease-docs"} data-salon={s.code}>
                  <EditToggle hint={EDIT_HINT} />
                  {view === "files" ? <LeasePanel s={s} /> : <LeaseDocsPanel s={s} />}
                </div>
              ) : null}
            </>
          )}
        </div>

        <footer className="flex flex-col gap-1.5 border-t border-line/60 pt-4 text-sm text-muted">
          <p className="m-0 max-w-[90ch]">
            Source: {sample ? "fictional sample data" : data.LEASE_META.source || "the Lease Portfolio Master"} and the STC Leases folder. Statuses are as of that file; day counts
            are live. When a document is signed or an action closes, update the Lease Portfolio Master so the next import carries it here.
          </p>
          <p className="m-0 max-w-[90ch]">Floor plans, equipment, HVAC units and data gaps stay in Salon Details.</p>
          <p className="m-0 max-w-[90ch]">This is an operating summary, not legal advice. Have counsel review any option exercise or amendment.</p>
        </footer>
      </section>
      <div className="stc">
        <div className={`toast${toastText ? " show" : ""}`} role="status" aria-live="polite">
          {toastText}
        </div>
      </div>
    </SalonCtxProvider>
  );
}

function SalonPicker({ salons, value, onChange }: { salons: Salon[]; value: string; onChange: (code: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <label htmlFor="stc-lease-salon" className="text-sm font-semibold">
        Salon
      </label>
      <select
        id="stc-lease-salon"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-line bg-white/80 px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-bronze"
      >
        {STATES.map((st) => (
          <optgroup key={st} label={st}>
            {salons
              .filter((s) => s.state === st)
              .map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} · {s.name}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/* ── Overview: alert, lease portfolio, renewal calendar, term runway ───────── */

const urgencyOf = (r: Row): Urgency | null => (r.dKey == null ? null : urgency(r.dKey));

function Overview({ rows, today, onOpen }: { rows: Row[]; today: string; onOpen: (code: string) => void }) {
  // A passed notice deadline on a lease still running: the option may be lost unless it was exercised in writing.
  const passed = rows.filter((r) => r.keyIsNotice && r.dKey != null && r.dKey < 0 && r.dExp != null && r.dExp >= 0);
  // Everything due within two years, past-due dates (and leases already in holdover) included.
  const upcoming = rows.filter((r) => r.dKey != null && r.dKey <= 730);
  const later = rows.length - upcoming.length;

  return (
    <>
      <div className="stc">
        <StcLeaseFlags />
      </div>
      {passed.length ? (
        <div role="alert" className={cx(cardClass, "flex items-start gap-3.5 border-l-4 border-l-[#c2412d] p-4")}>
          <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-[#c2412d]" />
          <p className="m-0 text-sm">
            <b>
              Renewal notice date passed for {passed.length} running lease{passed.length === 1 ? "" : "s"}:{" "}
              {passed.map((r) => `${r.s.name} (${fmtDate(r.L.noticeDeadline)})`).join(", ")}.
            </b>{" "}
            Unless the option was exercised in writing, extending is now the landlord&apos;s choice. File the proof in the salon&apos;s lease documents if it went
            out.
          </p>
        </div>
      ) : null}

      <section aria-label="STC lease portfolio" className={cx(cardClass, "overflow-hidden")}>
        <div className="px-5 py-4">
          <CardTitle>Lease portfolio</CardTitle>
          <p className="m-0 mt-1 text-sm text-muted">Soonest date first. Select a salon to open its lease.</p>
        </div>
        <div className="overflow-x-auto">
          <table className={cx(tableClass, "min-w-[980px]")} aria-label="STC leases">
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col">LOCATION</th>
                <th scope="col">LANDLORD</th>
                <th scope="col">EXPIRES</th>
                <th scope="col">OPTIONS</th>
                <th scope="col">NOTICE DUE</th>
                <th scope="col">STATUS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const u = urgencyOf(r);
                return (
                  <tr
                    key={r.s.code}
                    tabIndex={0}
                    data-salon={r.s.code}
                    onClick={() => onOpen(r.s.code)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpen(r.s.code);
                      }
                    }}
                    className="cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-bronze"
                  >
                    <th scope="row">
                      {r.s.name}
                      <div className="text-xs font-normal text-muted">
                        {r.s.code}
                        {r.L.location ? ` · ${r.L.location}` : ""}
                      </div>
                    </th>
                    <td>{r.L.landlord || "—"}</td>
                    <td className="font-mono whitespace-nowrap tabular-nums">
                      {fmtDate(r.L.expires)}
                      {r.dExp != null ? <div className="text-xs text-muted">{r.dExp < 0 ? `${-r.dExp} days into holdover` : dayLabel(r.dExp)}</div> : null}
                    </td>
                    <td>{optionsShort(r.L) || "—"}</td>
                    <td className="font-mono whitespace-nowrap tabular-nums">
                      {r.L.noticeDeadline ? fmtDate(r.L.noticeDeadline) : "—"}
                      {r.keyIsNotice && r.dKey != null ? <div className="text-xs text-muted">{dayLabel(r.dKey)}</div> : null}
                    </td>
                    <td>
                      <div className="flex flex-col items-start gap-1">
                        {u ? <Pill className={URGENCY_PILL[u]}>{statusLabel(r, u)}</Pill> : null}
                        {r.L.status ? <span className="text-xs text-muted">{r.L.status}</span> : null}
                      </div>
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
          The next date that matters for each salon within two years: the renewal notice deadline, or the end of the term when no option is left. Select a card
          to open that salon&apos;s lease.
        </p>
        <ul aria-label="Color key" className="m-0 mt-3 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-sm">
          {(Object.keys(URGENCY) as Urgency[]).map((key) => (
            <li key={key} className="inline-flex items-center gap-2">
              <span aria-hidden className="size-3 rounded-full" style={{ background: URGENCY[key].color }} />
              {URGENCY[key].label}
            </li>
          ))}
        </ul>
        <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(270px,100%),1fr))] gap-4" data-testid="stc-calendar">
          {upcoming.map((r) => {
            const u = urgencyOf(r) ?? "far";
            return (
              <button
                key={r.s.code}
                type="button"
                onClick={() => onOpen(r.s.code)}
                className={cx(
                  "glass-tile glass-hover relative flex flex-col gap-3 overflow-hidden rounded-2xl p-5 pt-6 text-left text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze",
                  URGENCY[u].card,
                )}
              >
                <span aria-hidden className="absolute inset-x-0 top-0 h-1.5" style={{ background: URGENCY[u].color }} />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lg font-semibold">{r.s.name}</span>
                  {r.dKey != null && <Pill className={URGENCY_PILL[u]}>{dayLabel(r.dKey)}</Pill>}
                </div>
                <div>
                  <div className="text-sm text-muted">{r.keyIsNotice ? "Notice deadline" : r.dKey != null && r.dKey < 0 ? "Term ended · in holdover" : "Term ends · no option left"}</div>
                  <div className="text-[22px] leading-tight font-semibold">{fmtDate(r.key)}</div>
                </div>
                {r.L.requiredAction ? <p className="m-0 text-sm leading-relaxed">{r.L.requiredAction}</p> : null}
                <dl className="m-0 mt-auto flex flex-col text-sm leading-relaxed">
                  {[
                    ["Term ends", fmtDate(r.L.expires)],
                    ["Options", optionsShort(r.L) || "—"],
                    ["Landlord", r.L.landlord || "—"],
                    ["Owner", r.L.owner || "—"],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-baseline justify-between gap-3 border-t border-line/50 py-1.5">
                      <dt className="text-muted">{label}</dt>
                      <dd className="m-0 text-right font-medium">{value}</dd>
                    </div>
                  ))}
                </dl>
              </button>
            );
          })}
        </div>
        {later > 0 ? (
          <p className="m-0 mt-3 text-sm text-muted">
            {later} more salon{later === 1 ? " has" : "s have"} nothing due in the next two years; see the lease portfolio above.
          </p>
        ) : null}
      </Card>

      <Card>
        <CardTitle>Term runway</CardTitle>
        <p className="m-0 mt-1 text-sm text-muted">Time left on each current term, and the notice deadline that keeps the next option alive.</p>
        <div className="mt-4 overflow-x-auto">
          <Runway today={today} rows={[...rows].sort((a, b) => (a.L.expires || "9999").localeCompare(b.L.expires || "9999"))} />
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm text-muted">
          <LegendSwatch color="var(--color-bronze)">Current term</LegendSwatch>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" aria-hidden>
              <path d="M6 0 12 6 6 12 0 6Z" fill="#e07b00" />
            </svg>
            Notice deadline (colored by how soon)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="12" height="12" aria-hidden>
              <rect x="1" y="1" width="10" height="10" fill="none" stroke="#c2412d" strokeWidth="2" strokeDasharray="2 2" />
            </svg>
            Past its end (holdover)
          </span>
        </div>
      </Card>
    </>
  );
}

/* ── Buff City Soap leases: read from the BCS Lease Book, so they always match it ───────── */

/** The Home row name for a BCS Lease Book key (e.g. "empire" is Sioux Falls), when there is one. */
const bcsHomeName = (key: string) => COMPANY_LOCATIONS.find((l) => l.leaseBookKey === key)?.name;

function BcsLeases({ book, today, onOpen }: { book: LeaseBookData; today: string; onOpen: (key: string) => void }) {
  const keys = [...book.order].filter((k) => book.stores[k]).sort((a, b) => book.stores[a].noticeDeadline.localeCompare(book.stores[b].noticeDeadline));
  if (!keys.length) return null;
  return (
    <section aria-label="Buff City Soap leases" className={cx(cardClass, "overflow-hidden")} data-testid="stc-bcs-leases">
      <div className="px-5 py-4">
        <CardTitle>Buff City Soap leases</CardTitle>
        <p className="m-0 mt-1 text-sm text-muted">
          From the BCS Lease Book, so these always match it: change a lease there and it shows here. Soonest notice first. Select a store to open its file.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className={cx(tableClass, "min-w-[980px]")} aria-label="BCS leases">
          <thead className={tableHeadClass}>
            <tr>
              <th scope="col">LOCATION</th>
              <th scope="col">LANDLORD</th>
              <th scope="col">EXPIRES</th>
              <th scope="col">OPTIONS</th>
              <th scope="col">NOTICE DUE</th>
              <th scope="col">STATUS</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => {
              const st = book.stores[k];
              const dExp = daysTo(st.exp, today);
              const dNotice = daysTo(st.noticeDeadline, today);
              const hasOption = st.options.length > 0;
              const u = hasOption ? (dNotice == null ? null : urgency(dNotice)) : dExp == null ? null : urgency(dExp);
              const home = bcsHomeName(k);
              const label = home && home !== st.name ? `${home} (${st.name})` : st.name;
              return (
                <tr
                  key={k}
                  tabIndex={0}
                  data-store={k}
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
                    <Link href={bcsLeaseHref(k)} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                      {label}
                    </Link>
                    <div className="text-xs font-normal text-muted">
                      {st.city}
                      {st.center ? ` · ${st.center}` : ""}
                    </div>
                  </th>
                  <td>{st.landlord || "—"}</td>
                  <td className="font-mono whitespace-nowrap tabular-nums">
                    {fmtDate(st.exp)}
                    {dExp != null ? <div className="text-xs text-muted">{dExp < 0 ? `${-dExp} days into holdover` : dayLabel(dExp)}</div> : null}
                  </td>
                  <td>{hasOption ? `${st.options.length} × renewal, to ${fmtDate(st.runway)}` : "None remaining"}</td>
                  <td className="font-mono whitespace-nowrap tabular-nums">
                    {hasOption ? fmtDate(st.noticeDeadline) : "—"}
                    {hasOption && dNotice != null ? <div className="text-xs text-muted">{dayLabel(dNotice)}</div> : null}
                  </td>
                  <td>
                    <div className="flex flex-col items-start gap-1">
                      {u ? <Pill className={URGENCY_PILL[u]}>{bcsStatusLabel(hasOption, u)}</Pill> : null}
                      {st.nextAction ? <span className="text-xs text-muted">{st.nextAction}</span> : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function bcsStatusLabel(hasOption: boolean, u: Urgency) {
  if (!hasOption) return u === "over" ? "Term ended" : u === "far" ? "Active" : "Term ends soon";
  return { over: "Notice past due", soon: "Notice soon", mid: "Notice in 1–2 yrs", far: "Active" }[u];
}

function statusLabel(r: Row, u: Urgency) {
  if (!r.keyIsNotice) return u === "over" ? "Term ended" : u === "far" ? "Active" : "Term ends soon";
  return { over: "Notice past due", soon: "Notice soon", mid: "Notice in 1–2 yrs", far: "Active" }[u];
}

function Runway({ rows, today }: { rows: Row[]; today: string }) {
  if (!rows.length) return null;
  const startYear = Number(today.slice(0, 4)) - 1;
  const lastYear = Math.max(startYear + 6, ...rows.map((r) => (r.L.expires ? Number(r.L.expires.slice(0, 4)) + 1 : startYear)));
  const L = 150;
  const R = 16;
  const W = 1000;
  const rowH = 30;
  const top = 26;
  const H = top + rows.length * rowH + 22;
  const x = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const frac = (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 31536e6;
    return L + ((y + frac - startYear) / (lastYear - startYear)) * (W - L - R);
  };
  const years: number[] = [];
  for (let y = startYear; y <= lastYear; y += lastYear - startYear > 12 ? 2 : 1) years.push(y);
  const tx = x(today);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Lease term runway for ${rows.length} salons`} className="block w-full min-w-[760px]">
      {years.map((y) => {
        const X = x(`${y}-01-01`);
        return (
          <g key={y}>
            <line x1={X} x2={X} y1={top - 6} y2={H - 16} stroke="var(--color-line)" strokeOpacity={0.6} />
            <text x={X} y={14} textAnchor="middle" className="fill-muted font-mono text-[11px]">
              {y}
            </text>
          </g>
        );
      })}
      {rows.map((r, i) => {
        const cy = top + i * rowH + rowH / 2;
        const ex = r.L.expires ? x(r.L.expires) : null;
        return (
          <g key={r.s.code}>
            <text x={0} y={cy + 4} className="fill-ink text-[12.5px] font-semibold">
              {r.s.name.length > 20 ? `${r.s.name.slice(0, 19)}…` : r.s.name}
            </text>
            {ex != null && ex > tx ? (
              <rect x={tx} y={cy - 6} width={ex - tx} height={12} rx={2} fill="var(--color-bronze)">
                <title>{`${r.s.name}: term ends ${fmtDate(r.L.expires)}`}</title>
              </rect>
            ) : ex != null ? (
              <rect x={ex} y={cy - 6} width={Math.max(tx - ex, 3)} height={12} rx={2} fill="none" stroke="#c2412d" strokeWidth={1.5} strokeDasharray="3 2">
                <title>{`${r.s.name}: term ended ${fmtDate(r.L.expires)}`}</title>
              </rect>
            ) : null}
            {r.L.noticeDeadline ? (
              <path
                d={`M${x(r.L.noticeDeadline)} ${cy - 12} l6 6 -6 6 -6 -6Z`}
                fill={r.dKey != null && r.keyIsNotice ? URGENCY[urgency(r.dKey)].color : "var(--color-ink)"}
                stroke="white"
                strokeWidth={1.5}
              >
                <title>{`Notice deadline ${fmtDate(r.L.noticeDeadline)}`}</title>
              </path>
            ) : null}
          </g>
        );
      })}
      <g>
        <line x1={tx} x2={tx} y1={top - 8} y2={H - 16} stroke="var(--color-ink)" strokeWidth={1.5} strokeDasharray="4 3" />
        <text x={tx + 5} y={H - 4} className="fill-ink font-mono text-[11px] font-semibold">
          Today
        </text>
      </g>
    </svg>
  );
}
