import ExcelJS from "exceljs";

/** Synthetic Spa Engagement workbook. Invented salons, people and figures only. */

export const SPA_FIXTURE_COMPANY = "JB and Associates"; // the one company the vendored parser admits (a constant in its source)
export const SPA_FIXTURE_OTHER_COMPANY = "Fixture Other Co";
export const SPA_FIXTURE_WEIGHTS = { perBed: 0.25, perUniquePerBed: 0.25, uniquePct: 0.5 } as const;

export interface SpaFixtureSalon {
  salon: string;
  company: string;
  salonNumber: string;
  ownership: "Corp" | "Fran";
  spaSessions: number;
  totalUniqueTanners: number;
  uniqueSpaTanners: number;
  spaBeds: number;
}

export const SPA_FIXTURE_SALONS: readonly SpaFixtureSalon[] = [
  { salon: "Fixture Aurora", company: SPA_FIXTURE_COMPANY, salonNumber: "0307", ownership: "Fran", spaSessions: 32, totalUniqueTanners: 80, uniqueSpaTanners: 20, spaBeds: 4 },
  { salon: "Fixture Brook", company: SPA_FIXTURE_COMPANY, salonNumber: "0312", ownership: "Fran", spaSessions: 16, totalUniqueTanners: 40, uniqueSpaTanners: 6, spaBeds: 2 },
  { salon: "Fixture Calder", company: SPA_FIXTURE_COMPANY, salonNumber: "0468", ownership: "Fran", spaSessions: 9, totalUniqueTanners: 60, uniqueSpaTanners: 6, spaBeds: 3 },
  { salon: "Fixture Dunmore", company: SPA_FIXTURE_OTHER_COMPANY, salonNumber: "0101", ownership: "Corp", spaSessions: 24, totalUniqueTanners: 48, uniqueSpaTanners: 12, spaBeds: 2 },
  { salon: "Fixture Eastmoor", company: SPA_FIXTURE_OTHER_COMPANY, salonNumber: "0102", ownership: "Corp", spaSessions: 5, totalUniqueTanners: 50, uniqueSpaTanners: 2, spaBeds: 5 },
];

const rankEq = (values: readonly number[], v: number) => values.filter((o) => o > v).length + 1;

export function expectedSpaRanks(salons: readonly SpaFixtureSalon[]) {
  const vals = salons.map((s) => ({
    perBed: s.spaSessions / s.spaBeds,
    perUniquePerBed: s.spaSessions / s.totalUniqueTanners / s.spaBeds,
    uniquePct: s.uniqueSpaTanners / s.totalUniqueTanners,
  }));
  const ranks = vals.map((v) => ({
    perBed: rankEq(vals.map((x) => x.perBed), v.perBed),
    perUniquePerBed: rankEq(vals.map((x) => x.perUniquePerBed), v.perUniquePerBed),
    uniquePct: rankEq(vals.map((x) => x.uniquePct), v.uniquePct),
  }));
  const scores = ranks.map((r) => SPA_FIXTURE_WEIGHTS.perBed * r.perBed + SPA_FIXTURE_WEIGHTS.perUniquePerBed * r.perUniquePerBed + SPA_FIXTURE_WEIGHTS.uniquePct * r.uniquePct);
  return salons.map((salon, i) => ({ salon, values: vals[i], ranks: ranks[i], overall: scores.filter((s) => s < scores[i]).length + 1 }));
}

const utc = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };

export interface SpaFixtureOptions {
  salons?: readonly SpaFixtureSalon[];
  dailyEnd?: string;
  titleRange?: string;
}

export async function buildSpaWorkbook(options: SpaFixtureOptions = {}): Promise<Uint8Array> {
  const salons = options.salons ?? SPA_FIXTURE_SALONS;
  const dailyEnd = options.dailyEnd ?? "2026-09-01";
  const titleRange = options.titleRange ?? "9/1 - 9/1";
  const ranked = expectedSpaRanks(salons);
  const workbook = new ExcelJS.Workbook();

  const summary = workbook.addWorksheet("All Summary");
  summary.getCell("B1").value = `Spa Sessions per Unique Tanner per Spa Bed: ${titleRange}`;
  ([["Corp", 29, 98, 14, 7], ["Fran", 57, 180, 32, 9], ["All", 86, 278, 46, 16]] as [string, number, number, number, number][]).forEach(([label, a, b, c, d], i) => {
    const row = summary.getRow(2 + i);
    row.getCell(5).value = label; row.getCell(6).value = a; row.getCell(7).value = b; row.getCell(8).value = c; row.getCell(9).value = d;
  });
  const headerRow = 10;
  ["", "Salon", "Ownership", "DM", "RM", "Spa Sessions", "Total Unique Tanners", "Unique Spa Tanners", "# of Spa Beds",
    "Spa Sessions per Bed", "Rank", "Spa Sessions per Unique Tanner per Spa Bed", "Rank", "Unique Spa Tanner % of Total Unique", "Rank", "Overall Rank",
  ].forEach((h, i) => { if (h) summary.getRow(headerRow).getCell(i + 1).value = h; });
  summary.getRow(headerRow - 1).getCell(11).value = SPA_FIXTURE_WEIGHTS.perBed;
  summary.getRow(headerRow - 1).getCell(13).value = SPA_FIXTURE_WEIGHTS.perUniquePerBed;
  summary.getRow(headerRow - 1).getCell(15).value = SPA_FIXTURE_WEIGHTS.uniquePct;
  ranked.forEach((e, i) => {
    const c = summary.getRow(headerRow + 1 + i);
    c.getCell(2).value = e.salon.salon; c.getCell(3).value = e.salon.ownership;
    c.getCell(4).value = "Fixture, Manager"; c.getCell(5).value = "Fixture, Regional"; // invented names: must never reach the facts
    c.getCell(6).value = e.salon.spaSessions; c.getCell(7).value = e.salon.totalUniqueTanners;
    c.getCell(8).value = e.salon.uniqueSpaTanners; c.getCell(9).value = e.salon.spaBeds;
    c.getCell(10).value = e.values.perBed; c.getCell(11).value = e.ranks.perBed;
    c.getCell(12).value = e.values.perUniquePerBed; c.getCell(13).value = e.ranks.perUniquePerBed;
    c.getCell(14).value = e.values.uniquePct; c.getCell(15).value = e.ranks.uniquePct; c.getCell(16).value = e.overall;
  });

  const daily = workbook.addWorksheet("Unique by Day");
  ["DB", "Date", "DBStoreCode", "StoreLocation", "UniqueTanners", "UniqueSpaTanners", "TotalVisits", "SpaVisits"].forEach((h, i) => { daily.getRow(1).getCell(i + 1).value = h; });
  let r = 2;
  for (const s of salons) {
    daily.getRow(r).getCell(1).value = "DB1"; daily.getRow(r).getCell(2).value = utc(dailyEnd);
    daily.getRow(r).getCell(3).value = s.salonNumber; daily.getRow(r).getCell(4).value = s.salon;
    daily.getRow(r).getCell(5).value = s.totalUniqueTanners; daily.getRow(r).getCell(6).value = s.uniqueSpaTanners;
    daily.getRow(r).getCell(7).value = s.totalUniqueTanners + 12; daily.getRow(r).getCell(8).value = s.spaSessions;
    r += 1;
  }

  const roster = workbook.addWorksheet("Roster");
  ["StoreLocation", "RM", "DM", "Trainer", "Manager", "MainTech", "Franchise Support Manager", "Corp", "OwnershipGroup", "DateOpened",
    "SalonNumber", "StoreCode", "Address1", "City", "State", "ZipCode", "Phone1", "Phone2", "e-mail", "DM E-mail", "Corp/Fran",
  ].forEach((h, i) => { roster.getRow(1).getCell(i + 1).value = h; });
  salons.forEach((s, i) => {
    const c = roster.getRow(2 + i);
    c.getCell(1).value = s.salon; c.getCell(2).value = "Fixture, Regional"; c.getCell(3).value = "Fixture, Manager";
    c.getCell(8).value = s.company; c.getCell(9).value = s.ownership === "Corp" ? "Consolidated" : "Franchisees";
    c.getCell(10).value = utc("2014-03-11"); c.getCell(11).value = s.salonNumber;
    c.getCell(14).value = "Nowhere"; c.getCell(15).value = "ZZ"; c.getCell(21).value = s.ownership;
  });

  const equipment = workbook.addWorksheet("Equipment Counts");
  ["DB", "DBStoreCode", "StoreLocation", "TypeDescription", "EquipmentCount", "Category", "Corp"].forEach((h, i) => { equipment.getRow(1).getCell(i + 1).value = h; });
  let e = 2;
  for (const s of salons) {
    for (let n = 0; n < s.spaBeds; n += 1) {
      const c = equipment.getRow(e);
      c.getCell(1).value = "DB1"; c.getCell(2).value = `1000000${n}`; c.getCell(3).value = s.salon;
      c.getCell(4).value = `SPA Unit ${n + 1}`; c.getCell(5).value = 1; c.getCell(6).value = "Spa"; c.getCell(7).value = s.ownership;
      e += 1;
    }
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
