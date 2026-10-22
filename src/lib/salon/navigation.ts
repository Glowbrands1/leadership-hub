import { PORTFOLIO, PORT_TABS, SALON_TABS } from "./calc";

/**
 * The previous Salon page (and Home's links into it) used fictitious location ids
 * and tab names. Map the one that exists in the real portfolio; everything else
 * opens the Portfolio.
 */
const LEGACY_LOCATIONS: Record<string, string> = { "overland-park": "KS-OP" };
const LEGACY_TABS: Record<string, { salon: string; portfolio: string }> = {
  floorplan: { salon: "plan", portfolio: "portfolio" },
  hvac: { salon: "hvac", portfolio: "porthvac" },
  team: { salon: "overview", portfolio: "portfolio" },
  documents: { salon: "docs", portfolio: "portfolio" },
};

export const tabsFor = (code: string) => (code === PORTFOLIO ? PORT_TABS : SALON_TABS).map((t) => t[0]);

export interface SalonView {
  salon: string;
  tab: string | null;
  room: string | null;
  /** True when the URL named a salon; otherwise the page may restore the last one viewed. */
  fromUrl: boolean;
}

interface ParamReader {
  get(name: string): string | null;
}

/** Work out which salon, tab and room to show from `?salon=&tab=&room=`, legacy `?location=`, or `#CODE`. */
export function resolveView(params: ParamReader, codes: ReadonlySet<string>, hash = ""): SalonView {
  const isCode = (c: string | null | undefined): c is string => !!c && (c === PORTFOLIO || codes.has(c));
  let salon: string | null = null;
  const fromParam = params.get("salon");
  const legacy = params.get("location");
  const fromHash = hash.replace(/^#/, "");
  if (isCode(fromParam)) salon = fromParam;
  else if (legacy) salon = isCode(LEGACY_LOCATIONS[legacy]) ? LEGACY_LOCATIONS[legacy] : PORTFOLIO;
  else if (isCode(fromHash)) salon = fromHash;
  const fromUrl = salon !== null;
  salon ??= PORTFOLIO;

  let tab = params.get("tab");
  if (tab && LEGACY_TABS[tab] && !tabsFor(salon).includes(tab)) tab = LEGACY_TABS[tab][salon === PORTFOLIO ? "portfolio" : "salon"];
  if (tab && !tabsFor(salon).includes(tab)) tab = null;

  return { salon, tab, room: params.get("room"), fromUrl };
}

export function viewHref(pathname: string, view: { salon: string; tab: string; room?: string | null }): string {
  const sp = new URLSearchParams();
  sp.set("salon", view.salon);
  sp.set("tab", view.tab);
  if (view.room) sp.set("room", view.room);
  return `${pathname}?${sp.toString()}`;
}
