"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { PORTFOLIO, PORT_TABS, SALON_TABS, STATES } from "@/lib/salon/calc";
import { indexDiscrepancies, type DiscrepancyIndex } from "@/lib/salon/discrepancies";
import { liveGaps, type GapItem } from "@/lib/salon/live-gaps";
import { movedLeaseHref, resolveView, tabsFor, viewHref } from "@/lib/salon/navigation";
import type { Salon, SalonDataset } from "@/lib/salon/types";
import { EditToggle } from "./edit-ui";
import { PortfolioHead, PortfolioPanel } from "./portfolio-panels";
import { SalonHead, SalonPanel } from "./salon-panels";

export interface SalonCtx {
  data: SalonDataset;
  today: string;
  disc: DiscrepancyIndex;
  current: string;
  room: string | null;
  openSalon: (code: string, tab?: string) => void;
  setTab: (tab: string) => void;
  showRoom: (id: string) => void;
  goRoom: (id: string) => void;
  copy: (value: string) => void;
  /** The fictional sample set is showing: source lines say so instead of naming company files. */
  sample: boolean;
  /** The signed-in person may edit; the edit controls exist only then (the database checks again on save). */
  canEdit: boolean;
  /** Where each gap of each salon comes from (database source only). */
  gapItems: Record<string, GapItem[]> | null;
  /** A Leadership Hub administrator (may change settings). */
  isAdmin: boolean;
  /** Uploaded files are available (database source): the Documents tab lists and opens them. */
  filesEnabled: boolean;
  editMode: boolean;
  setEditMode: (on: boolean) => void;
  /** user id -> display name. */
  names: Record<string, string>;
}

const Ctx = createContext<SalonCtx | null>(null);

/** Supplies the Salon Details context to its panels; the STC Lease Book (Leases) reuses the lease panels with it. */
export const SalonCtxProvider = Ctx;

export function useSalon() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useSalon must be used inside SalonDetailsApp or the STC Lease Book");
  return ctx;
}

// Per-browser conveniences only (last salon and tab), like the original page's localStorage use.
const STORE = "leadership-hub:v1:salon-details:";
const readStore = (k: string) => {
  try {
    return window.localStorage.getItem(STORE + k);
  } catch {
    return null;
  }
};
const writeStore = (k: string, v: string) => {
  try {
    window.localStorage.setItem(STORE + k, v);
  } catch {
    // Storage unavailable: nothing to remember.
  }
};

interface View {
  salon: string;
  tab: string;
  room: string | null;
}

const noSubscribe = () => () => {};

/** Opening a salon uses the requested tab, else the one last used for it in this browser, else the first. */
function viewFor(code: string, tab?: string | null): View {
  const valid = tabsFor(code);
  const remembered = tab ?? readStore(`tab:${code}`);
  return { salon: code, tab: remembered && valid.includes(remembered) ? remembered : valid[0], room: null };
}

function restoreTarget(codes: ReadonlySet<string>): string | null {
  const fromHash = resolveView(new URLSearchParams(), codes, window.location.hash);
  if (fromHash.fromUrl) return fromHash.salon;
  const last = readStore("last");
  return last && (codes.has(last) || last === PORTFOLIO) ? last : null;
}

/** sample: the data is the fictional sample set, which the banner states on every view. */
export function SalonDetailsApp({
  data: rawData,
  today,
  className = "",
  sample = false,
  canEdit = false,
  isAdmin = false,
  filesEnabled = false,
  names = {},
}: {
  data: SalonDataset;
  today: string;
  className?: string;
  sample?: boolean;
  canEdit?: boolean;
  isAdmin?: boolean;
  filesEnabled?: boolean;
  names?: Record<string, string>;
}) {
  // Gaps are worked out live from the data (database source); other sources keep their stored list.
  const live = useMemo(() => liveGaps(rawData), [rawData]);
  const data = live.data;
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const codes = useMemo(() => new Set(Object.keys(data.SALONS)), [data]);
  const disc = useMemo(() => indexDiscrepancies(data.HUB?.discrepancies ?? []), [data]);

  const [initial] = useState(() => resolveView(params, codes));
  // Without a salon in the URL, an old-style #CODE link or the last salon viewed in this
  // browser applies. Read on the client only (the server snapshot is null).
  const restored = useSyncExternalStore(
    noSubscribe,
    () => (initial.fromUrl ? null : restoreTarget(codes)),
    () => null,
  );
  const [chosen, setChosen] = useState<View | null>(() =>
    initial.fromUrl ? { salon: initial.salon, tab: initial.tab ?? tabsFor(initial.salon)[0], room: initial.room } : null,
  );
  const view: View = chosen ?? (restored ? viewFor(restored) : { salon: initial.salon, tab: initial.tab ?? tabsFor(initial.salon)[0], room: initial.room });
  const [editMode, setEditMode] = useState(false);
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollToRoom = useRef<string | null>(null);

  const openSalon = (code: string, tab?: string) => {
    // A salon's lease and its documents are in Leases → STC Lease Book now.
    const moved = movedLeaseHref(code, tab);
    if (moved) return router.push(moved);
    setChosen(viewFor(code, tab));
    writeStore("last", code);
    window.scrollTo({ top: 0 });
  };

  // Keep the address bar in sync without a server round trip.
  const { salon: vSalon, tab: vTab, room: vRoom } = view;
  // Until something is chosen or restored, leave the address alone (it may hold an old #CODE link).
  const settled = initial.fromUrl || chosen !== null || restored !== null;
  useEffect(() => {
    if (!settled) return;
    const href = viewHref(pathname, { salon: vSalon, tab: vTab, room: vRoom });
    if (href !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, "", href);
  }, [settled, pathname, vSalon, vTab, vRoom]);

  useEffect(() => {
    if (!scrollToRoom.current || vTab !== "plan") return;
    const el = document.querySelector(`.stc .plan .rm[data-room="${CSS.escape(scrollToRoom.current)}"]`);
    scrollToRoom.current = null;
    el?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [vTab, vRoom]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const setTab = (tab: string) => {
    setChosen({ ...view, tab });
    writeStore(`tab:${view.salon}`, tab);
  };
  const showRoom = (id: string) => setChosen({ ...view, room: id });
  const goRoom = (id: string) => {
    scrollToRoom.current = id;
    setChosen({ ...view, tab: "plan", room: id });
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

  const ctx: SalonCtx = { data, today, disc, current: view.salon, room: view.room, openSalon, setTab, showRoom, goRoom, copy, sample, gapItems: live.items, canEdit, isAdmin: canEdit && isAdmin, filesEnabled, editMode: canEdit && editMode, setEditMode, names };
  const salon: Salon | undefined = data.SALONS[view.salon];
  const tabs = salon ? SALON_TABS : PORT_TABS;
  const activeTab = tabs.some((t) => t[0] === view.tab) ? view.tab : tabs[0][0];

  // Phones: the tabs are one row that scrolls sideways (salon-details.css), so the selected tab is scrolled into the
  // middle of that row (sideways only; the page itself does not move). Wider screens wrap the tabs and never scroll.
  useEffect(() => {
    const list = document.getElementById("tabs");
    const tab = document.getElementById(`stc-tab-${activeTab}`);
    if (!list || !tab || list.scrollWidth <= list.clientWidth) return;
    const l = list.getBoundingClientRect();
    const t = tab.getBoundingClientRect();
    list.scrollLeft += t.left - l.left - (l.width - t.width) / 2;
  }, [activeTab, view.salon]);

  return (
    <Ctx value={ctx}>
      <div className={`stc ${className}`} data-testid="salon-details" data-sample={sample || undefined}>
        <div className="app">
          <Rail />
          <div className="main" role="region" aria-label="Salon details">
            <HubBanner sample={sample} />
            <header className="head" id="head">
              {salon ? <SalonHead s={salon} /> : <PortfolioHead />}
            </header>
            <EditToggle />
            <nav className="tabs" aria-label="Sections" role="tablist" id="tabs">
              {tabs.map(([k, label, soon]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  id={`stc-tab-${k}`}
                  aria-selected={k === activeTab}
                  aria-controls="stc-panel"
                  className={`tab${k === activeTab ? " active" : ""}`}
                  data-tab={k}
                  onClick={() => setTab(k)}
                >
                  {label}
                  {soon && !(k === "wiring" && salon?.electrical) ? <span className="soon">Not built</span> : null}
                  {k === "gaps" && salon?.gaps.length ? <span className="cnt">{salon.gaps.length}</span> : null}
                </button>
              ))}
            </nav>
            <section className="panel active" id="stc-panel" role="tabpanel" aria-labelledby={`stc-tab-${activeTab}`} data-panel={activeTab}>
              {salon ? <SalonPanel s={salon} tab={activeTab} /> : <PortfolioPanel tab={activeTab} />}
            </section>
          </div>
        </div>
        <div className={`toast${toastText ? " show" : ""}`} id="toast" role="status" aria-live="polite">
          {toastText}
        </div>
      </div>
    </Ctx>
  );
}

function Rail() {
  const { data, current, openSalon, sample } = useSalon();
  const all = Object.values(data.SALONS);
  return (
    <aside className="rail" aria-label="Salons">
      <div className="brand">
        <div className="sun"></div>
        <h1>
          Salon Details<small>Sun Tan City · JB &amp; Associates</small>
        </h1>
      </div>
      <div className="salon-select" data-hub-addition="">
        <label htmlFor="stc-salon-select">Salon</label>
        <select id="stc-salon-select" value={current} onChange={(e) => openSalon(e.target.value)}>
          <option value={PORTFOLIO}>Portfolio · {all.length} salons</option>
          {STATES.map((st) => (
            <optgroup key={st} label={st}>
              {all
                .filter((s) => s.state === st)
                .map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} · {s.name}
                    {s.gaps.length ? ` (${s.gaps.length} gap${s.gaps.length === 1 ? "" : "s"})` : ""}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="list" id="salonList">
        <button type="button" className={`salon-btn portfolio${current === PORTFOLIO ? " active" : ""}`} aria-current={current === PORTFOLIO ? "true" : undefined} onClick={() => openSalon(PORTFOLIO)}>
          Portfolio · {all.length} salons
        </button>
        {STATES.map((st) => (
          <RailGroup key={st} state={st} salons={all.filter((s) => s.state === st)} />
        ))}
      </div>
      <div className="rail-note">
        Orange counts are open data gaps per salon. {sample ? "Built from fictional sample data." : "Built from the SALON DETAILS workbook (Aug 31, 2026)."}
      </div>
    </aside>
  );
}

function RailGroup({ state, salons }: { state: string; salons: Salon[] }) {
  const { current, openSalon } = useSalon();
  return (
    <>
      <div className="eyebrow">{state}</div>
      {salons.map((s) => (
        <button
          key={s.code}
          type="button"
          className={`salon-btn${s.code === current ? " active" : ""}`}
          aria-current={s.code === current ? "true" : undefined}
          data-salon={s.code}
          onClick={() => openSalon(s.code)}
        >
          <span className="code">{s.code}</span>
          {s.name}
          {s.gaps.length ? <span className="gapn">{s.gaps.length}</span> : null}
        </button>
      ))}
    </>
  );
}

/** Hub addition: says what this page is and how many records await confirmation. */
function HubBanner({ sample }: { sample: boolean }) {
  const { disc, openSalon } = useSalon();
  const n = disc.all.length;
  return (
    <div className="hub-banner" data-hub-addition="">
      {sample ? (
        <span>
          <span className="sample-tag">Sample data</span> <b>Fictional salons for reviewing the design.</b> Names, floor plans, equipment, HVAC, leases and
          documents are made up; this is not company data.
        </span>
      ) : (
        <span>
          <b>Salon Details is maintained in the Leadership Hub.</b> Every change is saved with its history and can be restored. Items awaiting
          confirmation are decisions for the leadership team.
        </span>
      )}
      {n ? (
        <button type="button" onClick={() => openSalon(PORTFOLIO, "allgaps")}>
          {n} item{n === 1 ? "" : "s"} awaiting confirmation →
        </button>
      ) : null}
    </div>
  );
}

