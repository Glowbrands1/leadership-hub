import { tool } from "ai";
import { z } from "zod";
import {
  LEASE_BOOK,
  LEASE_DOCUMENTS,
  type LeaseBookData,
} from "../data/lease-book";
import { LEASES } from "../data/leases";
import { LOCATIONS } from "../data/locations";
import { daysUntil, type ToolResult } from "./app-tools";

/**
 * The Leadership Assistant's window onto the Leases page: the BCS Lease Book (the seven Buff City Soap leases
 * abstracted from the signed lease documents) and the Lease portfolio tab (sample data). Everything here is what the
 * Leases page already shows to anyone signed in to the hub, so it needs no extra access check. Read-only.
 */

export const LEASE_BOOK_PARTS = [
  "overview",
  "compare",
  "rent",
  "store",
  "portfolio",
] as const;
export type LeaseBookPart = (typeof LEASE_BOOK_PARTS)[number];

const RATING = { s: "Strong", f: "Fair", w: "Weak" } as const;
const SCORE = { s: 2, f: 1, w: 0 } as const;

export function urgencyLabel(days: number | null): string | null {
  if (days == null) return null;
  if (days < 0) return "Past due";
  if (days <= 365) return "Due within 12 months";
  if (days <= 730) return "Due in 1–2 years";
  return "More than 2 years out";
}

/** Match "Grand Island", "grand-island", "omaha" (Dodge's city) or a part of the name. */
export function findStore(book: LeaseBookData, q: string): string | null {
  const s = q.trim().toLowerCase();
  if (!s) return null;
  const keys = book.order;
  return (
    keys.find((k) => k === s || book.stores[k].name.toLowerCase() === s) ??
    keys.find(
      (k) =>
        book.stores[k].name.toLowerCase().includes(s) ||
        k.includes(s.replace(/\s+/g, "-")),
    ) ??
    keys.find(
      (k) =>
        book.stores[k].city.toLowerCase().includes(s) ||
        book.stores[k].center.toLowerCase().includes(s),
    ) ??
    null
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function tenantScores(book: LeaseBookData) {
  const max = book.dims.length * 2;
  return book.order
    .map((k) => ({
      store: book.stores[k].name,
      score: book.dims.reduce((sum, d) => sum + SCORE[d.r[k][0]], 0),
      outOf: max,
    }))
    .sort((a, b) => b.score - a.score);
}

export function summarizeLeaseBook(
  book: LeaseBookData,
  part: LeaseBookPart,
  today: string,
  opts: { store?: string; withinDays?: number } = {},
) {
  const storeRow = (k: string) => {
    const s = book.stores[k];
    const days = daysUntil(s.noticeDeadline, today);
    return {
      store: s.name,
      city: s.city,
      center: s.center,
      landlord: s.landlord,
      squareFeet: s.sf,
      monthlyBaseRent: s.mo,
      annualBaseRent: round2(s.mo * 12),
      baseRentPerSqFtPerYear: s.psf,
      currentTermStart: s.termStart,
      currentTermEnds: s.exp,
      noticeDays: s.noticeDays,
      noticeDeadline: s.noticeDeadline,
      daysUntilNoticeDeadline: days,
      urgency: urgencyLabel(days),
      noticeNote: s.noticeNote,
      nextAction: s.nextAction,
      optionsRemaining: s.options.map((o) => ({
        start: o.s,
        end: o.e,
        rentPerSqFt: o.psf,
        monthlyRent: o.mo,
        note: o.note,
      })),
      canHoldSiteThrough: s.runway,
      ifOptionLostTermEnds: s.runwayIfLost,
      scheduledRentStep: s.step
        ? { date: s.step.date, rentPerSqFt: s.step.psf, monthlyRent: s.step.mo }
        : null,
      otherKeyDate: s.event ?? null,
      history: s.pastNote ?? null,
    };
  };

  if (part === "overview") {
    let keys = [...book.order].sort((a, b) =>
      book.stores[a].noticeDeadline.localeCompare(
        book.stores[b].noticeDeadline,
      ),
    );
    if (opts.store) {
      const k = findStore(book, opts.store);
      keys = k ? [k] : [];
    }
    if (opts.withinDays != null)
      keys = keys.filter(
        (k) =>
          (daysUntil(book.stores[k].noticeDeadline, today) ?? Infinity) <=
          opts.withinDays!,
      );
    const all = book.order.map((k) => book.stores[k]);
    return {
      stores: keys.map(storeRow),
      portfolioTotals: {
        stores: all.length,
        squareFeet: all.reduce((s, x) => s + x.sf, 0),
        monthlyBaseRent: round2(all.reduce((s, x) => s + x.mo, 0)),
        annualBaseRent: round2(all.reduce((s, x) => s + x.mo * 12, 0)),
      },
    };
  }

  if (part === "compare") {
    return {
      terms: book.dims.map((d) => ({
        term: d.label,
        whyItMatters: d.why,
        bestInPortfolio: d.best,
        byStore: book.order.map((k) => ({
          store: book.stores[k].name,
          rating: RATING[d.r[k][0]],
          detail: d.r[k][1],
        })),
      })),
      tenantScores: tenantScores(book),
      scoring:
        "Strong 2, Fair 1, Weak 0, from the tenant's side. Our read, not a legal opinion.",
    };
  }

  if (part === "rent") {
    return {
      stores: [...book.order]
        .sort((a, b) => book.stores[a].psf - book.stores[b].psf)
        .map((k) => {
          const s = book.stores[k];
          const base = s.step ? s.step.psf : s.psf;
          const [o1, o2] = s.options;
          return {
            store: s.name,
            squareFeet: s.sf,
            monthlyBaseRent: s.mo,
            annualBaseRent: round2(s.mo * 12),
            rentPerSqFtNow: s.psf,
            scheduledStep: s.step
              ? { date: s.step.date, rentPerSqFt: s.step.psf }
              : null,
            option1RentPerSqFt: o1?.psf ?? null,
            option1IncreasePct: o1 ? round2((o1.psf / base - 1) * 100) : null,
            option2RentPerSqFt: o2?.psf ?? null,
            option2IncreasePct:
              o1 && o2 ? round2((o2.psf / o1.psf - 1) * 100) : null,
            optionNote: o1?.note ?? null,
          };
        }),
      note: "Base rent only, before CAM, taxes and insurance. All option rents are fixed in the leases; none reset to market.",
    };
  }

  if (part === "store") {
    const k = opts.store ? findStore(book, opts.store) : null;
    if (!k)
      return {
        error: opts.store
          ? `No BCS store matches "${opts.store}".`
          : "Name a store for part store.",
        storesAvailable: book.order.map((x) => book.stores[x].name),
      };
    return {
      summary: storeRow(k),
      ratings: book.dims.map((d) => ({
        term: d.label,
        rating: RATING[d.r[k][0]],
        detail: d.r[k][1],
        bestInPortfolio: d.best,
      })),
      fullAbstract: book.abstracts[k],
      documentsOnFile: (LEASE_DOCUMENTS[k] ?? []).map((d) => ({
        title: d.title,
        note: d.note,
        uploaded: Boolean(d.file),
      })),
    };
  }

  // portfolio: the Leases page's "Lease portfolio" tab.
  return {
    leases: LEASES.map((l) => ({
      location:
        LOCATIONS.find((x) => x.id === l.locationId)?.name ?? l.locationId,
      landlord: l.landlord,
      start: l.start,
      expires: l.expires,
      noticeDue: l.noticeDue,
      daysUntilNotice: daysUntil(l.noticeDue, today),
      monthlyRent: l.monthlyRent,
      renewalOptions: l.renewalOptions,
      escalations: l.escalations,
      camNnn: l.camNnn,
      documents: l.documents.map((d) => d.name),
    })),
    warning:
      "The Lease portfolio tab is SAMPLE data (placeholder locations), not real leases. Say so if you use it. The real leases are in the BCS Lease Book.",
  };
}

export function makeLeaseBookTool(
  today: () => string,
  /** The lease book as the person may read it (the latest approved version); the built-in copy by default. */
  load: () => Promise<LeaseBookData> = async () => LEASE_BOOK,
) {
  return tool({
    description:
      "Read the Leases page: the BCS Lease Book, the seven Buff City Soap leases (Dodge, Grand Island, Bellevue, Lee's Summit, Kearney, Empire, Dawley) abstracted from the signed lease documents. Use it for any question about these leases and for analysis (renewal risk, negotiation strategy, comparing terms, rent, deadlines). part: overview (every store: landlord, size, rent, term, notice deadline with days left and urgency, next action, remaining options, how long we can hold the site; use withinDays for what is due soon); compare (12 key terms rated Strong/Fair/Weak per store with the best version in the portfolio, plus tenant scores); rent (rent ladder: $/sf now, scheduled steps, option rents and % increases); store (one store's FULL lease abstract: parties, guaranty, dates, every option and rent period, CAM/taxes/insurance, use, exclusive, co-tenancy, radius, go-dark, repairs, HVAC, default, assignment, franchisor rider, our asks for the next renewal, terms working for and against us, data gaps and the source document for each fact); portfolio (the Lease portfolio tab, which is sample data). For a deep analysis read overview and compare first, then store for each store that matters.",
    inputSchema: z.object({
      part: z
        .enum(LEASE_BOOK_PARTS)
        .optional()
        .describe("overview (default) | compare | rent | store | portfolio"),
      store: z
        .string()
        .max(80)
        .optional()
        .describe(
          'Store name or city, e.g. "Dodge", "Grand Island". Required for part store; narrows overview.',
        ),
      withinDays: z
        .number()
        .int()
        .min(0)
        .max(3650)
        .optional()
        .describe(
          "overview only: just stores whose notice deadline is within this many days (or already past).",
        ),
    }),
    execute: async ({
      part = "overview",
      store,
      withinDays,
    }): Promise<ToolResult> => {
      const t = today();
      const book = await load().catch(() => LEASE_BOOK);
      const data = summarizeLeaseBook(book, part, t, { store, withinDays });
      const label = {
        overview: "Overview",
        compare: "Compare terms",
        rent: "Rent ladder",
        store: store ?? "Store file",
        portfolio: "Lease portfolio",
      }[part];
      return {
        source:
          part === "portfolio"
            ? "Leases · Lease portfolio (sample)"
            : `BCS Lease Book · ${label}`,
        href: "/leases",
        data: {
          today: t,
          ...data,
          builtOn: book.builtOn,
          caution:
            part === "portfolio"
              ? undefined
              : "Abstracted from the signed leases (mostly scans) and kept in sync as new documents are approved: tell the person to confirm figures against the signed originals before sending any notice. Operating summary, not legal advice. Two leases (Empire, Kearney) have confidentiality clauses; keep it internal.",
        },
      };
    },
  });
}
