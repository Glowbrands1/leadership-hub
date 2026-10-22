import type { Discrepancy } from "./types";

export const STATUS_LABEL: Record<Discrepancy["status"], string> = {
  pending: "Pending confirmation",
  disputed: "Disputed",
  stale: "Status may be out of date",
  unconfirmed: "Unconfirmed",
};

/** Look-ups from records to the discrepancies that concern them. Nothing is resolved here. */
export function indexDiscrepancies(items: Discrepancy[]) {
  const byRoom = new Map<string, Discrepancy[]>();
  const bySalon = new Map<string, Discrepancy[]>();
  const byHvac = new Map<string, Discrepancy[]>();
  const byAction = new Map<number, Discrepancy[]>();
  const byDocument = new Map<string, Discrepancy[]>();
  const portfolio: Discrepancy[] = [];
  const push = <K,>(m: Map<K, Discrepancy[]>, k: K, d: Discrepancy) => {
    const list = m.get(k) ?? [];
    if (!list.includes(d)) list.push(d);
    m.set(k, list);
  };
  for (const d of items) {
    for (const r of d.rooms ?? []) {
      push(byRoom, `${r.salon}|${r.room}`, d);
      push(bySalon, r.salon, d);
    }
    for (const s of d.salons ?? []) {
      if (s === "*") portfolio.push(d);
      else push(bySalon, s, d);
    }
    for (const t of d.hvacTags ?? []) push(byHvac, t, d);
    for (const n of d.actions ?? []) push(byAction, n, d);
    for (const x of d.documents ?? []) {
      push(byDocument, `${x.salon}|${x.file}`, d);
      push(bySalon, x.salon, d);
    }
  }
  return {
    all: items,
    portfolio,
    forRoom: (salon: string, room: string | null) => (room ? (byRoom.get(`${salon}|${room}`) ?? []) : []),
    forSalon: (salon: string) => bySalon.get(salon) ?? [],
    forHvac: (tag: string) => byHvac.get(tag) ?? [],
    forAction: (n: number) => byAction.get(n) ?? [],
    forDocument: (salon: string, file: string) => byDocument.get(`${salon}|${file}`) ?? [],
  };
}

export type DiscrepancyIndex = ReturnType<typeof indexDiscrepancies>;
