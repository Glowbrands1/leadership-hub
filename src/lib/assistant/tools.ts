import { tool } from "ai";
import { z } from "zod";
import { AS_OF } from "../clock";
import { ISSUES, MEASURABLES, PAST_MEETINGS, ROCKS, SCORECARD_WEEKS, TODOS } from "../data/l10";
import { LEASES } from "../data/leases";
import { LOCATIONS } from "../data/locations";
import { ORG_ROLES } from "../data/org";
import { BUSINESS_PLAN } from "../data/plan";
import {
  PERIOD_LABELS,
  cogsPurchaseTargets,
  ebitda,
  grossProfit,
  kpis,
  locationIdsForRegion,
  revenueTrend,
  summarize,
  variancePct,
  type Period,
} from "../data/financials";
import { daysBetween, formatCompactCurrency, formatCurrency, formatDate } from "../format";
import { hvacNextDue, hvacStatus, leaseStatus, measurableOnTrack, worstHvacStatus } from "../status";
import type { Location, RegionCode } from "../types";

/**
 * Read-only report tools for the Leadership Assistant.
 *
 * Every tool reads the fictitious mock data in `src/lib/data/*` and returns
 * `{ source, href, data }` so the UI can render a citation pill. There are no
 * write, update, delete, email or notify tools — `tools.test.ts` asserts that
 * the tool names and source files stay that way.
 */
export interface ReportResult {
  source: string;
  href: string;
  data: unknown;
}

const NOTE = `Mock data as of ${AS_OF}; edits made in a browser are not visible to the server.`;

function resolveLocation(input?: string): Location | undefined {
  if (!input) return undefined;
  const q = input.trim().toLowerCase();
  return LOCATIONS.find((l) => l.id === q || l.name.toLowerCase() === q) ?? LOCATIONS.find((l) => l.name.toLowerCase().includes(q) || l.id.includes(q));
}

function regionFor(input?: string): RegionCode | undefined {
  const q = input?.trim().toUpperCase();
  return q === "NE" || q === "KS" || q === "MO" ? q : undefined;
}

type Scope = { label: string; ids: string[]; param?: string; error?: string };

/** "Omaha West", "omaha-west", a region code ("KS") or nothing (all locations). */
function scopeFor(input?: string): Scope {
  if (!input) return { label: "All locations", ids: LOCATIONS.map((l) => l.id) };
  const region = regionFor(input);
  if (region) return { label: `${region} region`, ids: locationIdsForRegion(region) };
  const loc = resolveLocation(input);
  if (!loc) {
    return {
      label: "Unknown location",
      ids: [],
      error: `No location matches "${input}". Known: ${LOCATIONS.map((l) => l.name).join(", ")}.`,
    };
  }
  return { label: loc.name, ids: [loc.id], param: loc.id };
}

const locationInput = z.string().optional().describe('Location name or id (e.g. "Omaha West"), or a region code NE / KS / MO. Omit for all locations.');

// ── Financials ────────────────────────────────────────────────

const PERIODS = ["week", "mtd", "lastMonth", "qtd", "ytd"] as const;

export function getFinancials({ location, period = "mtd" }: { location?: string; period?: Period }): ReportResult {
  const scope = scopeFor(location);
  const label = PERIOD_LABELS[period];
  const href = `/financials?period=${period}${location && regionFor(location) ? `&region=${regionFor(location)}` : ""}`;
  if (scope.error) return { source: `Financials · ${label}`, href, data: { error: scope.error } };
  const { actual, budget, prior } = summarize(period, scope.ids);
  const k = kpis({ actual, budget, prior });
  const line = (key: keyof typeof actual) => ({
    actual: formatCurrency(actual[key]),
    budget: formatCurrency(budget[key]),
    priorYear: formatCurrency(prior[key]),
    varianceVsBudgetPct: Number(variancePct(actual[key], budget[key]).toFixed(1)),
  });
  return {
    source: `Financials · ${scope.label}, ${label}`,
    href,
    data: {
      note: NOTE,
      scope: scope.label,
      period: label,
      kpis: {
        revenue: formatCompactCurrency(k.revenue),
        ebitda: formatCompactCurrency(k.ebitda),
        ebitdaMarginPct: Number((k.revenue ? (k.ebitda / k.revenue) * 100 : 0).toFixed(1)),
        grossProfit: formatCompactCurrency(grossProfit(actual)),
        laborPctOfRevenue: Number(k.laborPct.toFixed(1)),
        cogsVsTargetPct: Number(k.cogsVsTarget.toFixed(1)),
      },
      pnl: { revenue: line("revenue"), cogs: line("cogs"), labor: line("labor"), occupancy: line("occupancy"), marketing: line("marketing"), other: line("other") },
      ebitdaBudget: formatCompactCurrency(ebitda(budget)),
      revenueTrendLast6CompleteMonths: revenueTrend(scope.ids).map((r) => ({ month: r.month, revenue: formatCurrency(r.revenue) })),
      cogsPurchasesVsTargetThisMonth: cogsPurchaseTargets(scope.ids).map((c) => ({
        location: LOCATIONS.find((l) => l.id === c.locationId)?.name,
        actual: formatCurrency(c.actual),
        target: formatCurrency(c.target),
      })),
    },
  };
}

// ── Leases ────────────────────────────────────────────────────

export function getLeases({
  location,
  status,
  noticeWithinDays,
}: {
  location?: string;
  status?: "Active" | "Notice soon" | "Expiring";
  noticeWithinDays?: number;
}): ReportResult {
  const scope = scopeFor(location);
  const href = `/leases${scope.param ? `?location=${scope.param}` : ""}`;
  const source = `Leases · ${scope.label}${noticeWithinDays !== undefined ? `, notice within ${noticeWithinDays} days` : ""}`;
  if (scope.error) return { source, href, data: { error: scope.error } };
  const rows = LEASES.filter((l) => scope.ids.includes(l.locationId))
    .map((l) => ({
      lease: l,
      status: leaseStatus(l),
      daysToNotice: daysBetween(AS_OF, l.noticeDue),
      daysToExpiry: daysBetween(AS_OF, l.expires),
    }))
    .filter((r) => (status ? r.status === status : true))
    .filter((r) => (noticeWithinDays === undefined ? true : r.daysToNotice >= 0 && r.daysToNotice <= noticeWithinDays));
  return {
    source,
    href,
    data: {
      note: NOTE,
      count: rows.length,
      totalMonthlyRent: formatCurrency(rows.reduce((s, r) => s + r.lease.monthlyRent, 0)),
      leases: rows.map(({ lease: l, status: s, daysToNotice, daysToExpiry }) => ({
        location: LOCATIONS.find((x) => x.id === l.locationId)?.name,
        landlord: l.landlord,
        status: s,
        monthlyRent: formatCurrency(l.monthlyRent),
        start: formatDate(l.start),
        expires: formatDate(l.expires),
        noticeDue: formatDate(l.noticeDue),
        daysToNotice,
        daysToExpiry,
        renewalOptions: l.renewalOptions,
        escalations: l.escalations,
        camNnn: l.camNnn,
        documents: l.documents.map((d) => `${d.name} (${d.pages} pp)`),
      })),
    },
  };
}

// ── L10 ───────────────────────────────────────────────────────

export const L10_PARTS = ["scorecard", "rocks", "todos", "issues", "recaps"] as const;
export type L10Part = (typeof L10_PARTS)[number];

export function getL10({ part }: { part: L10Part }): ReportResult {
  const href = part === "recaps" ? "/l10#past-meetings" : "/l10";
  switch (part) {
    case "scorecard":
      return {
        source: "L10 · Scorecard, last 4 weeks",
        href,
        data: {
          note: NOTE,
          weeks: SCORECARD_WEEKS,
          measurables: MEASURABLES.map((m) => ({
            name: m.name,
            owner: m.owner,
            goal: m.goal,
            direction: m.direction === "atLeast" ? "at least" : "at most",
            unit: m.unit,
            weeks: m.weeks,
            // null = not entered yet (never counted as off track); bidirectional goals are never flagged.
            offTrackWeeks: SCORECARD_WEEKS.filter((_, i) => {
              const v = m.weeks[i];
              return v !== null && v !== undefined && !measurableOnTrack(m, v);
            }),
          })),
        },
      };
    case "rocks":
      return { source: "L10 · Rocks, Q4 2026", href, data: { note: NOTE, rocks: ROCKS.map((r) => ({ ...r, due: r.due ? formatDate(r.due) : null })) } };
    case "todos":
      return {
        source: "L10 · To-dos",
        href,
        data: { note: NOTE, todos: TODOS.map((t) => ({ ...t, due: formatDate(t.due), location: LOCATIONS.find((l) => l.id === t.locationId)?.name })) },
      };
    case "issues":
      return {
        source: "L10 · Issues list",
        href,
        data: { note: NOTE, issues: ISSUES.map((i) => ({ title: i.title, owner: i.owner, detail: i.detail, location: LOCATIONS.find((l) => l.id === i.locationId)?.name })) },
      };
    case "recaps":
      return {
        source: "L10 · Past meeting recaps",
        href,
        data: { note: NOTE, meetings: PAST_MEETINGS.map((m) => ({ ...m, date: formatDate(m.date) })) },
      };
  }
}

// ── HVAC ──────────────────────────────────────────────────────

export function getHvac({ location }: { location?: string }): ReportResult {
  const scope = scopeFor(location);
  const href = `/salon${scope.param ? `?location=${scope.param}&tab=hvac` : "?tab=hvac"}`;
  const source = `HVAC · ${scope.label}`;
  if (scope.error) return { source, href, data: { error: scope.error } };
  return {
    source,
    href,
    data: {
      note: NOTE,
      locations: LOCATIONS.filter((l) => scope.ids.includes(l.id)).map((l) => ({
        location: l.name,
        worstStatus: worstHvacStatus(l.hvac),
        units: l.hvac.map((u) => ({
          unit: u.label,
          status: hvacStatus(u),
          lastService: formatDate(u.lastService),
          nextDue: formatDate(hvacNextDue(u)),
          daysUntilDue: daysBetween(AS_OF, hvacNextDue(u)),
          intervalDays: u.intervalDays,
        })),
      })),
    },
  };
}

// ── Business plan, locations, org chart ───────────────────────

export function getBusinessPlan(): ReportResult {
  return { source: `Business Plan · ${BUSINESS_PLAN.year}`, href: "/business-plan", data: { note: NOTE, ...BUSINESS_PLAN } };
}

export function getLocations(): ReportResult {
  return {
    source: "Locations · All salons",
    href: "/salon",
    data: {
      note: NOTE,
      locations: LOCATIONS.map((l) => ({
        id: l.id,
        name: l.name,
        region: l.region,
        address: l.address,
        squareFeet: l.squareFeet,
        tanningRooms: l.tanningRooms,
        spaSuites: l.spaSuites,
        director: l.director,
        teamSize: l.team.length,
        hvacWorstStatus: worstHvacStatus(l.hvac),
      })),
    },
  };
}

export function getOrgChart(): ReportResult {
  return {
    source: "Org Chart · Accountability chart",
    href: "/org-chart",
    data: {
      note: NOTE,
      seats: ORG_ROLES.map((r) => ({ name: r.name ?? "OPEN SEAT", title: r.title, level: r.level, region: r.region ?? "All regions" })),
      openSeats: ORG_ROLES.filter((r) => r.name === null).length,
    },
  };
}

// ── AI SDK tool definitions ───────────────────────────────────

export const reportTools = {
  getFinancials: tool({
    description: "SAMPLE data only (not real figures): the demo Financials report: KPIs, P&L vs budget and prior year, revenue trend, COGS purchases vs target. For real salon sales or comps use getSalonReports instead.",
    inputSchema: z.object({
      location: locationInput,
      period: z.enum(PERIODS).optional().describe("week | mtd (default) | lastMonth | qtd | ytd"),
    }),
    execute: async (input) => getFinancials(input),
  }),
  getLeases: tool({
    description: "Read the Leases report: landlord, rent, expiry, notice dates, renewal options, escalations and status for each salon lease.",
    inputSchema: z.object({
      location: locationInput,
      status: z.enum(["Active", "Notice soon", "Expiring"]).optional(),
      noticeWithinDays: z.number().int().min(0).max(3650).optional().describe("Only leases whose notice date falls within this many days from today."),
    }),
    execute: async (input) => getLeases(input),
  }),
  getL10: tool({
    description: "Read the Leadership L10 meeting data: scorecard, rocks, to-dos, issues list or past meeting recaps.",
    inputSchema: z.object({ part: z.enum(L10_PARTS) }),
    execute: async (input) => getL10(input),
  }),
  getHvac: tool({
    description: "Read HVAC service status (Current / Due soon / Overdue) per unit and location.",
    inputSchema: z.object({ location: locationInput }),
    execute: async (input) => getHvac(input),
  }),
  getBusinessPlan: tool({
    description: "Read the Business Plan: core values, purpose, niche, 10-year, 3-year and 1-year targets.",
    inputSchema: z.object({}),
    execute: async () => getBusinessPlan(),
  }),
  getLocations: tool({
    description: "List all salons with region, size, rooms, director, team size and HVAC status.",
    inputSchema: z.object({}),
    execute: async () => getLocations(),
  }),
  getOrgChart: tool({
    description: "Read the accountability chart: every seat, who holds it, and which seats are open.",
    inputSchema: z.object({}),
    execute: async () => getOrgChart(),
  }),
};

export type ReportToolName = keyof typeof reportTools;
