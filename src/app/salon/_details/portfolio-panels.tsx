"use client";

import {
  LEVELS,
  ORDER,
  STATES,
  avg,
  counts,
  daysTo,
  fmtDate,
  hvacAge,
  hvacStats,
  leaseTiles,
  modelCensus,
  money,
  optionsShort,
  portfolioTotals,
  salonsByState,
  sqftPerTon,
  whoClass,
} from "@/lib/salon/calc";
import type { HvacUnit, Salon } from "@/lib/salon/types";
import { ModelEditor, ModelTools } from "./model-edit";
import { ComputedGapsSetting, RegisterActions, StaleYearSetting } from "./gap-edit";
import { ActionsBillbacksEditor } from "./lease-edit";
import { LampTable, LevelChip, PendBadge, PendBox, RowButton, StatusPill, cssVar, ink3 } from "./parts";
import { Tile } from "./salon-panels";
import { useSalon } from "./SalonDetailsApp";

const warnStrong = { color: "var(--warn)", fontWeight: 600 } as const;

export function PortfolioHead() {
  const { data, sample } = useSalon();
  return (
    <>
      <div>
        <div className="eyebrow">Sun Tan City · JB &amp; Associates</div>
        <h2>Portfolio</h2>
        <div className="sub">
          <span>{Object.keys(data.SALONS).length} salons across Kansas, Missouri and Nebraska</span>
        </div>
      </div>
      <div className="asof">
        {sample
          ? "Sources: fictional sample data, generated for design review"
          : "Sources: SALON DETAILS (Aug 31, 2026) · STC TV sizes · Assets Export (Oct 6, 2026) · Lease Portfolio Master (Sep 11, 2026)"}
      </div>
    </>
  );
}

export function PortfolioPanel({ tab }: { tab: string }) {
  switch (tab) {
    case "portfolio":
      return <AllSalons />;
    case "portleases":
      return <PortLeases />;
    case "porthvac":
      return <PortHvac />;
    case "allgaps":
      return <AllGaps />;
    case "models":
      return <Models />;
    default:
      return null;
  }
}

function AllSalons() {
  const { data, today, openSalon } = useSalon();
  const tot = portfolioTotals(data, today);
  const all = salonsByState(data);
  const census = modelCensus(data);
  return (
    <>
      <div className="grid tiles" style={{ marginBottom: 18 }}>
        <Tile label="Salons" n={Object.keys(data.SALONS).length} d="active sheets" />
        <Tile label="Rooms" n={tot.rooms} d="numbered rooms" />
        <Tile label="UV beds" n={tot.uv} d="Levels 1–4 on the floor" />
        <Tile label="Spray" n={tot.spray} d="Versa Pro booths" />
        <Tile label="Spa" n={tot.spa} d="devices" />
        <Tile label="Empty" n={tot.empty} d="rooms with no equipment" />
        <Tile label="Rooftop units" n={tot.rtus} d={`${tot.tons} tons · ${tot.old} units 15+ yrs`} />
        <Tile label="Data gaps" n={tot.gaps} d="items to confirm" nStyle={{ color: "var(--warn)" }} />
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Salons</h3>
        <div className="tbl-wrap">
          <table className="dims">
            <thead>
              <tr>
                <th>Code</th>
                <th>Salon</th>
                <th style={{ textAlign: "right" }}>Sq ft</th>
                <th style={{ textAlign: "right" }}>Rooms</th>
                <th style={{ textAlign: "right" }}>UV</th>
                <th style={{ textAlign: "right" }}>Spray</th>
                <th style={{ textAlign: "right" }}>Spa</th>
                <th style={{ textAlign: "right" }}>Empty</th>
                <th>TVs</th>
                <th style={{ textAlign: "right" }}>RTUs</th>
                <th style={{ textAlign: "right" }}>Tons</th>
                <th>Lease ends</th>
                <th>Sheet date</th>
                <th style={{ textAlign: "right" }}>Gaps</th>
              </tr>
            </thead>
            <tbody>
              {all.map((s) => {
                const c = counts(s);
                const h = hvacStats(s, today);
                const L = data.LEASES[s.code];
                return (
                  <RowButton key={s.code} onActivate={() => openSalon(s.code)}>
                    <td className="num" style={{ fontSize: 13 }}>
                      {s.code}
                    </td>
                    <td>{s.name}</td>
                    <td className="r">{s.sqft ? s.sqft : "—"}</td>
                    <td className="r">{c.rooms}</td>
                    <td className="r">{c.uv}</td>
                    <td className="r">{c.spray}</td>
                    <td className="r">{c.spa}</td>
                    <td className="r">{c.empty || "—"}</td>
                    <td className="dim">{[s.tv?.counter, s.tv?.lobby].filter(Boolean).join(" / ") || "—"}</td>
                    <td className="r">{h.n}</td>
                    <td className="r">{h.tons}</td>
                    <td className="dim" style={(daysTo(L?.expires, today) ?? 1e9) < 365 ? warnStrong : undefined}>
                      {L ? fmtDate(L.expires) : "—"}
                    </td>
                    <td>{s.asOf}</td>
                    <td className="r">
                      {s.gaps.length ? (
                        <span className="chip" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>
                          {s.gaps.length}
                        </span>
                      ) : (
                        <span style={ink3}>0</span>
                      )}
                    </td>
                  </RowButton>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h3>Bed census by model</h3>
        <div className="tbl-wrap">
          <table className="dims">
            <thead>
              <tr>
                <th>Level</th>
                <th>Model</th>
                <th style={{ textAlign: "right" }}>Units</th>
                <th>Salons</th>
              </tr>
            </thead>
            <tbody>
              {census.map((row) => (
                <tr key={row.model}>
                  <td>
                    <LevelChip level={row.level} withTag={false} />
                  </td>
                  <td>{data.MODELS[row.model].name}</td>
                  <td className="r">{row.n}</td>
                  <td>{row.salons.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function PortLeases() {
  const { data, today, openSalon, disc, editMode } = useSalon();
  const t = leaseTiles(data, today);
  const all = salonsByState(data).filter((s) => data.LEASES[s.code]);
  const actions = data.ACTIONS.slice().sort((a, b) => (a.due || "").localeCompare(b.due || ""));
  const leaseFlags = disc.portfolio.filter((d) => d.area === "lease" && !d.actions?.length);
  return (
    <>
      <div className="grid tiles" style={{ marginBottom: 18 }}>
        <Tile label="Expired or expiring < 12 mo" n={t.expiring} d={`of ${t.rows.length} leases`} nStyle={{ color: "var(--l4)" }} />
        <Tile label="No option remaining" n={t.noOption} d="renewals must be negotiated" />
        <Tile label="Landlord owes replacement" n={t.landlordReplaces} d="HVAC, per lease" nStyle={{ color: "var(--ok-ink)" }} />
        <Tile label="$1,000 HVAC caps" n={t.caps} d="live, landlord above" />
        <Tile label="No CAM audit right" n={t.noAudit} d="leases" nStyle={{ color: "var(--warn)" }} />
        <Tile label="Open billbacks" n={money(t.billTotal.lo)} d={`to ${money(t.billTotal.hi)} owed to us`} nStyle={{ fontSize: 22 }} />
      </div>
      {leaseFlags.map((d) => (
        <PendBox key={d.id} d={d} />
      ))}
      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Critical dates · soonest first</h3>
        <div className="tbl-wrap">
          <table className="dims">
            <thead>
              <tr>
                <th>Code</th>
                <th>Salon</th>
                <th>Landlord</th>
                <th>Expires</th>
                <th style={{ textAlign: "right" }}>Days</th>
                <th>Options</th>
                <th>Notice by</th>
                <th style={{ textAlign: "right" }}>Days</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {t.rows.map(({ s, L, d }) => {
                const dn = daysTo(L.noticeDeadline, today);
                const flags = disc.forSalon(s.code).filter((x) => x.area === "lease");
                return (
                  <RowButton key={s.code} onActivate={() => openSalon(s.code, "lease")}>
                    <td className="num" style={{ fontSize: 13 }}>
                      {s.code}
                    </td>
                    <td>{s.name}</td>
                    <td>{L.landlord}</td>
                    <td className="dim">{fmtDate(L.expires)}</td>
                    <td className="r" style={d != null && d < 365 ? warnStrong : undefined}>
                      {d == null ? "—" : d < 0 ? `${-d} past` : d}
                    </td>
                    <td>{optionsShort(L)}</td>
                    <td className="dim">{L.noticeDeadline ? fmtDate(L.noticeDeadline) : "—"}</td>
                    <td className="r">{dn == null ? "—" : dn}</td>
                    <td>
                      <StatusPill status={L.status} />
                      {flags.length ? (
                        <>
                          {" "}
                          <PendBadge items={flags} />
                        </>
                      ) : null}
                    </td>
                  </RowButton>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3>HVAC · who pays, by salon</h3>
        <div className="tbl-wrap">
          <table className="dims">
            <thead>
              <tr>
                <th>Code</th>
                <th>Salon</th>
                <th>Service &amp; repairs</th>
                <th>Replacement</th>
                <th>Our limit</th>
                <th>Required of us</th>
              </tr>
            </thead>
            <tbody>
              {all.map((s) => {
                const Q = data.LEASES[s.code].quick;
                return (
                  <RowButton key={s.code} onActivate={() => openSalon(s.code, "hvac")}>
                    <td className="num" style={{ fontSize: 13 }}>
                      {s.code}
                    </td>
                    <td>{s.name}</td>
                    <td className={whoClass(Q.service)} style={{ fontWeight: 600 }}>
                      {Q.service}
                    </td>
                    <td className={whoClass(Q.replacement)} style={{ fontWeight: 600 }}>
                      {Q.replacement}
                    </td>
                    <td>{Q.limit}</td>
                    <td style={{ fontSize: 13 }}>{Q.required}</td>
                  </RowButton>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--ink-3)", marginTop: 8 }}>
          <span className="ll" style={{ fontWeight: 600, color: "var(--ok-ink)" }}>
            Green
          </span>{" "}
          landlord owns it ·{" "}
          <span style={{ fontWeight: 600, color: "var(--warn)" }}>amber</span> ours up to a limit or unsettled · plain text is ours with no cap.
        </div>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Open billbacks · money owed to us</h3>
        <div className="tbl-wrap">
          <table className="dims">
            <thead>
              <tr>
                <th>Code</th>
                <th>What</th>
                <th style={{ textAlign: "right" }}>Amount</th>
                <th>Chasing</th>
                <th>Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {data.BILLBACKS.map((b, i) => {
                const cells = (
                  <>
                    <td className="num" style={{ fontSize: 13 }}>
                      {b.code || "—"}
                    </td>
                    <td>{b.what}</td>
                    <td className="r">{b.low === b.high ? money(b.low) : `${money(b.low)} – ${money(b.high)}`}</td>
                    <td>{b.who}</td>
                    <td>{b.status}</td>
                    <td style={{ fontSize: 13, color: "var(--ink-2)" }}>{b.notes}</td>
                  </>
                );
                return b.code ? (
                  <RowButton key={i} onActivate={() => openSalon(b.code, "lease")}>
                    {cells}
                  </RowButton>
                ) : (
                  <tr key={i}>{cells}</tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h3>Action register · {data.ACTIONS.filter((a) => a.status === "Open").length} open</h3>
        <div className="tbl-wrap">
          <table className="dims">
            <thead>
              <tr>
                <th>#</th>
                <th>Action</th>
                <th>Salon</th>
                <th>Owner</th>
                <th>Target</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {actions.map((a) => {
                const d = daysTo(a.due, today);
                const flags = disc.forAction(a.n);
                return (
                  <tr key={a.n}>
                    <td className="r">{a.n}</td>
                    <td>
                      <b style={{ fontWeight: 600 }}>{a.action}</b>
                      <div style={{ fontSize: 13, color: "var(--ink-2)", marginTop: 3 }}>{a.why}</div>
                    </td>
                    <td>
                      {a.codes.length
                        ? a.codes.map((c) => (
                            <button key={c} type="button" onClick={() => openSalon(c, "lease")} style={{ color: "var(--accent)", fontWeight: 600, fontSize: 12.5, display: "block" }}>
                              {c}
                            </button>
                          ))
                        : a.location}
                    </td>
                    <td style={{ fontSize: 13 }}>{a.owner}</td>
                    <td className="dim" style={d != null && d < 0 ? warnStrong : undefined}>
                      {fmtDate(a.due)}
                      {d != null && d < 0 ? (
                        <>
                          <br />
                          <span style={{ fontSize: 11.5 }}>{-d} days overdue</span>
                        </>
                      ) : null}
                    </td>
                    <td>
                      {a.status}
                      {flags.length ? (
                        <>
                          <br />
                          <PendBadge items={flags} style={{ marginTop: 4 }} />
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="note" style={{ maxWidth: 900, marginTop: 14 }}>
        From {data.LEASE_META.source || ""}. Day counts and overdue flags are live; statuses are as of that file. When a document gets signed or an action closes,
        update the Lease Portfolio Master so the next import carries it here.
      </div>
      {editMode ? <ActionsBillbacksEditor data={data} /> : null}
    </>
  );
}

function PortHvac() {
  const { data, today, openSalon, disc } = useSalon();
  const all = Object.values(data.SALONS);
  const live = all.flatMap((s) => (s.hvac ?? []).filter((u) => !u.retired).map((u) => ({ s, u, age: hvacAge(u, today) })));
  const ages = live.map((x) => x.age).filter((a): a is number => a != null);
  const average = avg(ages) ?? "—";
  const tons = live.reduce((a, x) => a + (x.u.tons || 0), 0);
  const ageCell = (a: number | null) =>
    a == null ? <span style={ink3}>—</span> : a >= 15 ? <span style={warnStrong}>{a} yrs</span> : `${a} yrs`;
  const oldest = live
    .slice()
    .sort((a, b) => (b.age ?? -1) - (a.age ?? -1))
    .slice(0, 15);
  const unitRow = (s: Salon, u: HvacUnit) => {
    const age = hvacAge(u, today);
    const flags = disc.forHvac(u.tag);
    const cells = (
      <>
        <td>
          {u.pos}
          {u.retired ? (
            <>
              {" "}
              <span className="chip" style={{ fontSize: 11 }}>
                retired {u.retiredDate}
              </span>
            </>
          ) : null}
          {flags.length ? (
            <>
              {" "}
              <PendBadge items={flags} />
            </>
          ) : null}
        </td>
        <td>{u.make ? `${u.make} ${u.model}` : <span style={{ color: "var(--warn)" }}>not recorded</span>}</td>
        <td className="r">{u.tons || "—"}</td>
        <td className="mono">{u.sn || "—"}</td>
        <td>{u.mfg || "—"}</td>
        <td className="r">{ageCell(age)}</td>
      </>
    );
    return u.retired ? (
      <tr key={u.tag} style={{ opacity: 0.55 }}>
        {cells}
      </tr>
    ) : (
      <RowButton key={u.tag} onActivate={() => openSalon(s.code)}>
        {cells}
      </RowButton>
    );
  };
  return (
    <>
      <div className="grid tiles" style={{ marginBottom: 18 }}>
        <Tile label="Rooftop units" n={live.length} d={`active across ${all.length} salons`} />
        <Tile label="Total cooling" n={tons} d="tons" />
        <Tile label="Average age" n={average} d="years, by manufacture date" />
        <Tile label="15+ years" n={live.filter((x) => (x.age ?? -1) >= 15).length} d="units past typical RTU life" nStyle={{ color: "var(--warn)" }} />
        <Tile label="20+ years" n={live.filter((x) => (x.age ?? -1) >= 20).length} d="replacement candidates" nStyle={{ color: "var(--warn)" }} />
      </div>
      <div className="card" style={{ marginBottom: 22 }}>
        <h3>Oldest 15 units in the fleet</h3>
        <div className="tbl-wrap">
          <table className="dims">
            <thead>
              <tr>
                <th>Salon</th>
                <th>Unit</th>
                <th>Make / model</th>
                <th style={{ textAlign: "right" }}>Tons</th>
                <th>Mfg</th>
                <th style={{ textAlign: "right" }}>Age</th>
              </tr>
            </thead>
            <tbody>
              {oldest.map(({ s, u, age }) => (
                <RowButton key={u.tag} onActivate={() => openSalon(s.code)}>
                  <td className="num" style={{ fontSize: 13 }}>
                    {s.code}
                  </td>
                  <td>{u.pos}</td>
                  <td>{u.make ? `${u.make} ${u.model}` : <span style={{ color: "var(--warn)" }}>not recorded</span>}</td>
                  <td className="r">{u.tons || "—"}</td>
                  <td>{u.mfg || "—"}</td>
                  <td className="r">{ageCell(age)}</td>
                </RowButton>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <h3 style={{ fontSize: 20, fontWeight: 600, marginBottom: 12 }}>Units by location</h3>
      {STATES.flatMap((st) =>
        all
          .filter((s) => s.state === st)
          .map((s) => {
            const h = hvacStats(s, today);
            const units = (s.hvac ?? [])
              .slice()
              .sort((a, b) => Number(a.retired) - Number(b.retired) || (hvacAge(b, today) ?? -1) - (hvacAge(a, today) ?? -1));
            const sAvg = avg(h.ages);
            const perTon = sqftPerTon(s.sqft, h.tons);
            return (
              <div className="gap-group" key={s.code}>
                <h3>
                  <span className="code">{s.code}</span>
                  {s.name}
                  <span style={{ fontSize: 13, fontWeight: 500, color: "var(--ink-3)" }}>
                    {h.n} unit{h.n === 1 ? "" : "s"} · {h.tons} tons{perTon != null ? ` · ${perTon} sq ft/ton` : ""}
                    {sAvg != null ? ` · avg ${sAvg} yrs` : ""}
                    {h.old ? (
                      <>
                        {" · "}
                        <span style={{ color: "var(--warn)" }}>{h.old} at 15+</span>
                      </>
                    ) : null}
                  </span>
                  <button type="button" onClick={() => openSalon(s.code)}>
                    Open salon →
                  </button>
                </h3>
                {units.length ? (
                  <div className="tbl-wrap">
                    <table className="dims">
                      <thead>
                        <tr>
                          <th>Unit</th>
                          <th>Make / model</th>
                          <th style={{ textAlign: "right" }}>Tons</th>
                          <th>Serial</th>
                          <th>Mfg</th>
                          <th style={{ textAlign: "right" }}>Age</th>
                        </tr>
                      </thead>
                      <tbody>{units.map((u) => unitRow(s, u))}</tbody>
                    </table>
                  </div>
                ) : (
                  <ul className="gaps">
                    <li>No units in the asset export.</li>
                  </ul>
                )}
              </div>
            );
          }),
      )}
      <div className="note" style={{ maxWidth: 820 }}>
        Ages are from the manufacture date in the asset export (Oct 6, 2026); the export&apos;s purchase and install dates are mostly the date the assets were entered,
        so they aren&apos;t used. Click a row or &quot;Open salon&quot; for the full unit cards.
      </div>
    </>
  );
}

const PORTFOLIO_GAPS = [
  "Olathe (KS-OLA) is closed and left out; its Rm 2 Open Sun now shows at St. Joseph Rm 42. The Crunch (Omaha) tab is dated Apr 11, 2020 and its four Passion 40/3 serials now appear at Pine Lake rooms 4–7, so it was left out as inactive. Confirm it can be retired from the workbook.",
  "The Beds / UV Beds lamp reference tabs are dated Jul 2022 and Mar 2018. Lamp specs here come from the Beds tab; Prestige 1600 has no lamp spec on file.",
  "Emergency lights are in most legends but only a few maps place them; a placement pass would let them show on every plan.",
  "No sheet records electrical, vendors or lease detail yet; those tabs are scaffolded and waiting on a source.",
];

function AllGaps() {
  const { data, disc, openSalon } = useSalon();
  return (
    <>
      <ComputedGapsSetting />
      <StaleYearSetting />
      <div className="gap-group" data-hub-addition="">
        <h3>Awaiting confirmation · {disc.all.length}</h3>
        <div className="note" style={{ maxWidth: 820, marginTop: 0, marginBottom: 10 }}>
          Where Marissa&apos;s newer page and the source files disagree, or a source is out of date. Both values are kept; nothing is resolved automatically. Each item
          names who can confirm it.
        </div>
        <div style={{ maxWidth: 820 }}>
          {disc.all.map((d) => {
            const codes = [...new Set([...(d.rooms ?? []).map((r) => r.salon), ...(d.documents ?? []).map((x) => x.salon), ...(d.salons ?? []).filter((c) => c !== "*")])];
            return (
              <PendBox
                key={d.id}
                d={d}
                actions={
                  <>
                    {codes.length ? (
                      <div style={{ marginTop: 6, display: "flex", gap: 12, flexWrap: "wrap" }}>
                        {codes.map((c) => (
                          <button key={c} type="button" style={{ color: "var(--accent)", fontWeight: 600, fontSize: 12.5 }} onClick={() => openSalon(c, d.area === "lease" ? "lease" : d.area === "documents" ? "docs" : "gaps")}>
                            Open {data.SALONS[c]?.name ?? c} →
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <RegisterActions d={d} />
                  </>
                }
              />
            );
          })}
        </div>
      </div>
      {disc.closed.length ? (
        <div className="gap-group" data-hub-addition="" data-testid="register-closed">
          <h3>Resolved · {disc.closed.length}</h3>
          <div style={{ maxWidth: 820 }}>
            {disc.closed.map((d) => (
              <PendBox key={d.id} d={d} actions={<RegisterActions d={d} />} />
            ))}
          </div>
        </div>
      ) : null}
      <div className="gap-group">
        <h3>Portfolio-wide</h3>
        <ul className="gaps">
          {PORTFOLIO_GAPS.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      </div>
      {salonsByState(data).map((s) => (
        <div className="gap-group" key={s.code}>
          <h3>
            <span className="code">{s.code}</span>
            {s.name}
            <button type="button" onClick={() => openSalon(s.code)}>
              Open salon →
            </button>
          </h3>
          {s.gaps.length ? (
            <ul className="gaps">
              {s.gaps.map((g, i) => (
                <li key={i}>{g}</li>
              ))}
            </ul>
          ) : (
            <ul className="gaps">
              <li className="ok">Nothing missing on this sheet.</li>
            </ul>
          )}
        </div>
      ))}
    </>
  );
}

function Models() {
  const { data, editMode } = useSalon();
  return (
    <>
      {editMode ? <ModelTools count={Object.keys(data.MODELS).length} /> : null}
      {ORDER.map((k) => {
        const ms = Object.entries(data.MODELS).filter(([, m]) => m.level === k);
        if (!ms.length) return null;
        return (
          <div className="level-block" key={k}>
            <div className="level-head" style={cssVar("--c", LEVELS[k].color)}>
              <div className="bar"></div>
              <h3>
                {LEVELS[k].name}
                {LEVELS[k].tag ? (
                  <>
                    {" "}
                    <span style={{ fontWeight: 500, color: "var(--ink-3)" }}>· {LEVELS[k].tag}</span>
                  </>
                ) : null}
              </h3>
            </div>
            {ms.map(([id, m]) => {
              const where = Object.values(data.SALONS).flatMap((s) =>
                s.rooms.filter((r) => (r.equip ?? []).some((e) => e.model === id)).map((r) => s.code + " rm " + r.id),
              );
              return (
                <div className="card" style={{ marginBottom: 10 }} key={id}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
                    <div>
                      <div className="model" style={{ fontSize: 16, fontWeight: 600 }}>
                        {m.name}
                      </div>
                      <div className="maker" style={{ color: "var(--ink-3)", fontSize: 13 }}>
                        {m.maker}
                        {m.time ? ` · ${m.time}` : ""}
                      </div>
                    </div>
                    <div style={{ fontSize: 13, color: "var(--ink-3)" }}>
                      {where.length} unit{where.length === 1 ? "" : "s"}
                    </div>
                  </div>
                  {where.length ? <div style={{ fontSize: 13, color: "var(--ink-2)", marginTop: 6 }}>{where.join(", ")}</div> : null}
                  <LampTable m={m} />
                  {editMode && data.meta?.equipment_models?.[id] ? <ModelEditor id={id} m={m} meta={data.meta.equipment_models[id]} /> : null}
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

