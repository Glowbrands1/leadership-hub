/**
 * Calculations from Marissa's Salon Details page (template.html), ported 1:1 as
 * pure functions. Keep behavior identical to the original: the parity tests
 * compare the Hub's output with her page's output for every salon and tab.
 */
import type { Door, Equipment, EquipmentModel, HvacUnit, Lease, Level, Room, Salon, SalonDataset } from "./types";

export const LEVELS: Record<Level, { key: Level; name: string; tag: string; color: string }> = {
  l4: { key: "l4", name: "Level 4", tag: "Instant", color: "var(--l4)" },
  vpro: { key: "vpro", name: "Versa Pro", tag: "Instant · Spray", color: "var(--l4)" },
  l3: { key: "l3", name: "Level 3", tag: "Fastest", color: "var(--l3)" },
  l2: { key: "l2", name: "Level 2", tag: "Faster", color: "var(--l2)" },
  l1: { key: "l1", name: "Level 1", tag: "Fast", color: "var(--l1)" },
  spa: { key: "spa", name: "Spa", tag: "Wellness", color: "var(--spa)" },
  empty: { key: "empty", name: "Empty", tag: "", color: "var(--empty)" },
  util: { key: "util", name: "Support", tag: "", color: "var(--room)" },
};
export const levelOf = (k: string) => LEVELS[k as Level] ?? LEVELS.util;

export const ORDER: Level[] = ["l4", "vpro", "l3", "l2", "l1", "spa"];
export const STATES = ["Kansas", "Missouri", "Nebraska"];
export const PORTFOLIO = "PORTFOLIO";

export const SALON_TABS: [string, string, boolean?][] = [
  ["overview", "Overview"],
  ["plan", "Floor Plan"],
  ["equipment", "Equipment"],
  ["dims", "Dimensions"],
  ["systems", "Safety & Systems"],
  ["hvac", "HVAC"],
  ["gaps", "Data Gaps"],
  ["lease", "Lease"],
  ["docs", "Documents"],
  ["wiring", "Electrical & Wiring", true],
  ["vendors", "Vendors", true],
];
export const PORT_TABS: [string, string][] = [
  ["portfolio", "All Salons"],
  ["portleases", "Leases"],
  ["porthvac", "HVAC"],
  ["allgaps", "All Data Gaps"],
  ["models", "Bed Models & Lamps"],
];

export type EquipView = Equipment & { m: EquipmentModel };

export function equip(r: Room, models: Record<string, EquipmentModel>): EquipView[] {
  return (r.equip ?? []).map((e) => ({ ...e, m: models[e.model] }));
}

export const isBedRoom = (r: Room) => !!r.id && ORDER.includes(r.level);

/** Numeric room-id comparison, as the original's `a.id - b.id`. */
export const byRoomId = (a: Room, b: Room) => Number(a.id) - Number(b.id);

export function counts(s: Salon) {
  const rooms = s.rooms.filter((r) => r.id);
  const uv = rooms.filter((r) => ["l1", "l2", "l3", "l4"].includes(r.level)).length;
  const spray = rooms.filter((r) => r.level === "vpro").length;
  const spaRooms = rooms.filter((r) => r.level === "spa");
  const spa = spaRooms.reduce((n, r) => n + (r.equip ?? []).length, 0);
  const empty = rooms.filter((r) => r.level === "empty").length;
  return { rooms: rooms.length, uv, spray, spa, spaRooms: spaRooms.length, empty };
}

/** Age from the "Mon YYYY" manufacture date, computed against today (the original froze it at 2026). */
export function hvacAge(u: Pick<HvacUnit, "mfg">, today: string): number | null {
  const y = /(\d{4})$/.exec(u.mfg ?? "")?.[1];
  return y ? Number(today.slice(0, 4)) - Number(y) : null;
}

export function hvacStats(s: Salon, today: string) {
  const live = (s.hvac ?? []).filter((u) => !u.retired);
  const ages = live.map((u) => hvacAge(u, today)).filter((a): a is number => a != null);
  return {
    n: live.length,
    tons: live.reduce((a, u) => a + (u.tons || 0), 0),
    old: ages.filter((a) => a >= 15).length,
    ages,
  };
}

export const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/** The original prints whole tonnages without decimals and fractional ones as-is. */
export const fmtTons = (t: number) => (t % 1 ? String(t) : t.toFixed(0));

export const sqftPerTon = (sqft: string | null, tons: number) =>
  sqft && tons ? Math.round(parseInt(sqft.replace(/,/g, ""), 10) / tons) : null;

const DAY = 86_400_000;
const utc = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Whole days from `today` to `iso` (negative when past); null when there is no date. */
export function daysTo(iso: string | undefined, today: string): number | null {
  if (!iso) return null;
  return Math.round((utc(iso) - utc(today)) / DAY);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Apr 30, 2026", as the original's toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric'}). */
export function fmtDate(iso: string | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

export function daysText(n: number | null): string {
  if (n == null) return "";
  if (n < 0) return `${-n} days past`;
  if (n === 0) return "today";
  return `${n} days`;
}

export const statusKind = (st: string) => (/ACTION/.test(st) ? "now" : /OK/.test(st) ? "ok" : "watch");

export function whoClass(t: string | undefined): "ll" | "amb" | "us" {
  const s = (t ?? "").toLowerCase();
  if (s.startsWith("landlord")) return "ll";
  if (s.includes("up to the limit") || s.startsWith("shared") || s.startsWith("unsettled") || s.startsWith("not addressed") || s.startsWith("arguable")) return "amb";
  return "us";
}

/**
 * Document type tag, as on the published page with one correction. Her first "lease"
 * pattern was meant to be /lease\b/ but contains a literal backspace character, so
 * names like "… Lease Summary.pdf" fall through to "Notice". That is kept as-is: which
 * label those files should have is a question for Marissa (discrepancy register).
 * Correction: the misspelling "Addemdum" is an amendment (two Kearney files), where
 * her page shows "Notice".
 */
export function docTag(f: string): string {
  const n = f.toLowerCase();
  if (/option|renew/.test(n)) return "Option";
  if (/amend|addend|addemdum|extension|extesion|covid/.test(n)) return "Amendment";
  if (/assign|consent/.test(n)) return "Assignment";
  if (/lease\x08|lease\.|lease agreement|retail agreement|lease agmt/.test(n)) return "Lease";
  if (/cam/.test(n)) return "CAM";
  return "Notice";
}

export const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Floor-plan label fitting, exactly as the original renderPlan. */
export function roomPlanLabel(r: Room, es: EquipView[]) {
  let sub = "";
  if (r.id) {
    if (es.length > 1) sub = es.every((e) => e.m.level === "spa") ? es.map((e) => e.m.short).join(" + ") : "";
    else if (es.length === 1) sub = es[0].m.short;
    else sub = r.label || r.mapDesc || "";
    if (r.mapLabel) sub = r.mapLabel;
    if (r.standUp && !/stand/i.test(sub)) sub += " · Stand Up";
    if (r.inactive) sub += " (inactive)";
  } else sub = r.dims || "";
  let numText = r.id ? (r.level === "util" && r.label ? `${r.id} · ${r.label}` : r.id) : (r.label ?? "");
  let inlineNum = false;
  if (r.id && r.level === "util" && r.label) sub = "";
  if (r.level === "empty") sub = "";
  let fs = 10;
  let sub2 = "";
  if (sub) {
    fs = Math.min(10, (r.w - 8) / (sub.length * 0.58));
    if (fs < 7 && r.mapLabel && sub === r.mapLabel) {
      const ws = sub.split(" ");
      if (ws.length > 1 && r.h >= 50) {
        const k = Math.ceil(ws.length / 2);
        sub = ws.slice(0, k).join(" ");
        sub2 = ws.slice(k).join(" ");
      } else sub = ws[0];
      fs = Math.min(10, (r.w - 8) / (Math.max(sub.length, sub2.length) * 0.58));
    }
    if (fs < 7 || r.h < 30) {
      sub = "";
      sub2 = "";
    }
  }
  if (!sub && r.mapLabel && r.id && r.h < 30 && r.w - 8 > (r.id.length + 3 + r.mapLabel.length) * 11 * 0.58) {
    numText = `${r.id} · ${r.mapLabel}`;
    inlineNum = true;
  }
  const numY = r.y + r.h / 2 + (sub2 ? -8 : sub ? -2 : 5);
  const title = r.id ? "Room " + r.id + (r.mapLabel ? " · " + r.mapLabel : sub ? " · " + sub : "") : (r.label ?? "");
  const smallNum = !r.id || inlineNum || (r.level === "util" && !!r.label);
  return { sub, sub2, fs, numText, numY, title, smallNum };
}

/** Plan extents and the SVG viewBox, including door labels that sit outside the walls. */
export function planGeometry(s: Salon) {
  const rs = s.rooms;
  const minX = Math.min(...rs.map((r) => r.x));
  const maxX = Math.max(...rs.map((r) => r.x + r.w));
  const minY = Math.min(...rs.map((r) => r.y));
  const maxY = Math.max(...rs.map((r) => r.y + r.h));
  let vx0 = minX, vy0 = minY, vx1 = maxX, vy1 = maxY;
  const doors = s.doors.map((d) => {
    vx0 = Math.min(vx0, d.x - 10);
    vy0 = Math.min(vy0, d.y - 6);
    vx1 = Math.max(vx1, d.x + d.w + 10);
    vy1 = Math.max(vy1, d.y + d.h + 6);
    return { door: d, bar: doorBar(d, minX, maxX, minY, maxY), cx: d.x + d.w / 2, cy: d.y + d.h / 2 };
  });
  const pad = 28;
  return {
    wall: { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
    doors,
    viewBox: `${vx0 - pad} ${vy0 - pad} ${vx1 - vx0 + pad * 2} ${vy1 - vy0 + pad * 2}`,
    width: vx1 - vx0 + pad * 2,
  };
}

function doorBar(d: Door, minX: number, maxX: number, minY: number, maxY: number) {
  if (d.y + d.h <= minY + 2) return { x: d.x + 4, y: minY - 3, w: Math.max(d.w - 8, 30), h: 6, rx: 2 };
  if (d.y >= maxY - 2) return { x: d.x + 4, y: maxY - 3, w: Math.max(d.w - 8, 30), h: 6, rx: 2 };
  if (d.x <= minX + 2) return { x: minX - 3, y: d.y + 2, w: 6, h: Math.max(d.h - 4, 18), rx: 2 };
  if (d.x + d.w >= maxX - 2) return { x: maxX - 3, y: d.y + 2, w: 6, h: Math.max(d.h - 4, 18), rx: 2 };
  return { x: d.x + 2, y: d.y + 2, w: d.w - 4, h: d.h - 4, rx: 3 };
}

export const fixtureBoxWidth = (key: string) => (key.length > 2 ? 26 : key.length > 1 ? 20 : 15);

/** Overview "Recent installs" and "Oldest on record". */
export function installFacts(s: Salon, models: Record<string, EquipmentModel>) {
  const rooms = s.rooms.filter((r) => r.id);
  const newest = rooms.flatMap((r) =>
    equip(r, models)
      .filter((e) => e.installed)
      .map((e) => `Rm ${r.id} · ${e.m.name}, installed ${e.installed}`),
  );
  const oldest = rooms
    .flatMap((r) =>
      equip(r, models)
        .filter((e) => e.mfg)
        .map((e) => ({ t: `Rm ${r.id} · ${e.m.name}, manufactured ${e.mfg}`, y: (e.mfg!.match(/(20\d\d|19\d\d)/) || [])[1] })),
    )
    .filter((x) => x.y)
    .sort((a, b) => Number(a.y) - Number(b.y));
  return { newest, oldest };
}

export const SYSTEM_KEYS: Record<string, string> = {
  EX: "Exit signs",
  E: "Emergency lights",
  F: "Fire extinguishers",
  T: "Thermostats",
  S: "Security keypad",
  SF: "Sophos firewall",
  SW: "Switch",
  TV: "TVs",
  M: "Modem",
  R: "Router",
  OD: "Omada device",
  AP: "Access point",
  SWIT: "20-port switch",
  mw: "Main water shut-off",
  P: "Police button",
  "d/f": "Drinking fountain",
  TS: "Thermostat",
};

/** Safety & Systems cards: which fixture types to show, with map counts and legend text. */
export function systemCards(s: Salon) {
  const legendMap: Record<string, string> = {};
  for (const l of s.legend) {
    const m = l.match(/^\s*([A-Za-z/]+)\s*=\s*(.+)$/);
    if (m) legendMap[m[1].toUpperCase()] = m[2].trim();
    for (const p of l.split(/\s{2,}/)) {
      const m2 = p.match(/^\s*([A-Za-z/]+)\s*=\s*(.+)$/);
      if (m2) legendMap[m2[1].toUpperCase()] = m2[2].trim();
    }
  }
  const keys = [...new Set(["TV", ...Object.keys(s.fixCounts), ...Object.keys(legendMap).map((k) => (k === "X" ? "EX" : k))])].filter(
    (k) => SYSTEM_KEYS[k],
  );
  return keys.map((k) => ({
    key: k,
    what: SYSTEM_KEYS[k],
    n: s.fixCounts[k] || 0,
    legend: legendMap[k === "EX" ? "X" : k] || legendMap[k] || "",
  }));
}

/** Portfolio → Leases tiles. */
export function leaseTiles(data: Pick<SalonDataset, "SALONS" | "LEASES" | "BILLBACKS">, today: string) {
  const rows = Object.values(data.SALONS)
    .filter((s) => data.LEASES[s.code])
    .map((s) => ({ s, L: data.LEASES[s.code], d: daysTo(data.LEASES[s.code].expires, today) }))
    .sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
  const cnt = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
  const billTotal = data.BILLBACKS.filter((b) => b.status === "Open").reduce((a, b) => ({ lo: a.lo + b.low, hi: a.hi + b.high }), { lo: 0, hi: 0 });
  return {
    rows,
    expiring: cnt((r) => r.d != null && r.d < 365),
    noOption: cnt((r) => /^None/i.test(r.L.options || "")),
    landlordReplaces: cnt((r) => /^landlord/i.test(r.L.quick?.replacement || "")),
    caps: cnt((r) => /\$1,000/.test(r.L.quick?.limit || "")),
    noAudit: cnt((r) => /^None/i.test(r.L.cam?.audit || "")),
    billTotal,
  };
}

/** First sentence of the options text, as the original's critical-dates table. */
export const optionsShort = (L: Lease) => (L.options || "").split(".")[0];

export function portfolioTotals(data: Pick<SalonDataset, "SALONS">, today: string) {
  const all = Object.values(data.SALONS);
  const tot = all.reduce(
    (a, s) => {
      const c = counts(s);
      a.rooms += c.rooms;
      a.uv += c.uv;
      a.spray += c.spray;
      a.spa += c.spa;
      a.empty += c.empty;
      a.gaps += s.gaps.length;
      return a;
    },
    { rooms: 0, uv: 0, spray: 0, spa: 0, empty: 0, gaps: 0 },
  );
  const h = all.map((s) => hvacStats(s, today));
  return {
    ...tot,
    rtus: h.reduce((a, x) => a + x.n, 0),
    tons: h.reduce((a, x) => a + x.tons, 0),
    old: h.reduce((a, x) => a + x.old, 0),
  };
}

/** Bed census by model, in level order then by unit count. */
export function modelCensus(data: Pick<SalonDataset, "SALONS" | "MODELS">) {
  const census: Record<string, { n: number; salons: Set<string> }> = {};
  for (const s of Object.values(data.SALONS))
    for (const r of s.rooms)
      for (const e of r.equip ?? []) {
        census[e.model] ??= { n: 0, salons: new Set() };
        census[e.model].n++;
        census[e.model].salons.add(s.code);
      }
  return ORDER.flatMap((k) =>
    Object.entries(census)
      .filter(([m]) => data.MODELS[m].level === k)
      .sort((a, b) => b[1].n - a[1].n)
      .map(([m, v]) => ({ level: k, model: m, n: v.n, salons: [...v.salons] })),
  );
}

export function salonsByState(data: Pick<SalonDataset, "SALONS">): Salon[] {
  const all = Object.values(data.SALONS);
  return STATES.flatMap((st) => all.filter((s) => s.state === st));
}

/** Today's date in Central time (where the salons are), as YYYY-MM-DD. */
export function todayInCentral(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
