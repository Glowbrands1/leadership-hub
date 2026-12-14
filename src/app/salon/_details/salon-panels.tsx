"use client";

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import {
  LEVELS,
  ORDER,
  avg,
  byRoomId,
  counts,
  daysText,
  daysTo,
  docTag,
  equip,
  fixtureBoxWidth,
  fmtDate,
  fmtTons,
  hvacAge,
  hvacStats,
  installFacts,
  isBedRoom,
  levelOf,
  planGeometry,
  roomPlanLabel,
  sqftPerTon,
  systemCards,
  whoClass,
} from "@/lib/salon/calc";
import { stcLeaseHref } from "@/lib/salon/navigation";
import type { Discrepancy, Room, Salon, SalonDataset } from "@/lib/salon/types";
import { LampTable, LevelChip, PendBadge, PendBox, RowButton, StatusPill, cssVar, ink3, worstStatus } from "./parts";
import { LastEdited } from "./edit-ui";
import { BedEditor, BedTools } from "./bed-edit";
import { AddHvacUnit, HvacEditor, RemovedUnits } from "./hvac-edit";
import { GapEditor, MarkResolved, RegisterActions, ResolvedFindings } from "./gap-edit";
import { UploadedFiles } from "./files-ui";
import { LeaseDocsEditor, LeaseEditor } from "./lease-edit";
import { RoomEditor, RoomTools } from "./room-edit";
import { SafetyEditor } from "./safety-edit";
import { SalonEditor } from "./salon-edit";
import { useSalon } from "./SalonDetailsApp";
import { RoomBreakers, Wiring } from "./wiring";

export function SalonHead({ s }: { s: Salon }) {
  const { copy, data } = useSalon();
  return (
    <>
      <div>
        <div className="eyebrow">{s.brandCode}</div>
        <h2>{s.name}</h2>
        <div className="sub">
          {s.address ? (
            <>
              <span>
                {s.address}{" "}
                <button type="button" className="copy" aria-label={`Copy address ${s.address}`} onClick={() => copy(s.address)}>
                  Copy
                </button>
              </span>
              <span className="sep">·</span>
            </>
          ) : null}
          {s.phone ? (
            <>
              <span>
                {s.phone}{" "}
                <button type="button" className="copy" aria-label={`Copy phone ${s.phone}`} onClick={() => copy(s.phone)}>
                  Copy
                </button>
              </span>
              <span className="sep">·</span>
            </>
          ) : null}
          <span>{s.sqft ? s.sqft + " sq ft" : <span style={ink3}>sq ft not on sheet</span>}</span>
        </div>
      </div>
      <div className="asof">
        Sheet dated <b>{s.asOf || "—"}</b>
        <br />
        Source tab: {s.sheet}
        <LastEdited id={s.code} meta={data.meta?.salons?.[s.code]} />
      </div>
    </>
  );
}

export function SalonPanel({ s, tab }: { s: Salon; tab: string }) {
  switch (tab) {
    case "overview":
      return <Overview s={s} />;
    case "plan":
      return <FloorPlan s={s} />;
    case "equipment":
      return <EquipmentPanel s={s} />;
    case "dims":
      return <Dimensions s={s} />;
    case "systems":
      return <Systems s={s} />;
    case "hvac":
      return <Hvac s={s} />;
    case "gaps":
      return <Gaps s={s} />;
    case "wiring":
      return s.electrical ? <Wiring key={s.code} s={s} /> : <Soon k={tab} />;
    case "vendors":
      return <Soon k={tab} />;
    default:
      return null;
  }
}

function TvText({ s }: { s: Salon }) {
  const t = s.tv ?? { counter: "", lobby: "", note: "" };
  const parts: string[] = [];
  if (t.counter) parts.push(`Behind counter ${t.counter}`);
  if (t.lobby) parts.push(`Lobby wall ${t.lobby}`);
  return (
    <>
      {parts.join(" · ") || <span style={ink3}>Sizes not on file</span>}
      {t.note ? (
        <>
          {" "}
          <span style={ink3}>({t.note})</span>
        </>
      ) : null}
    </>
  );
}

function Overview({ s }: { s: Salon }) {
  const { data, setTab, disc, editMode } = useSalon();
  const c = counts(s);
  const rooms = s.rooms.filter((r) => r.id);
  const util = s.rooms.filter((r) => r.level === "util").map((r) => r.label || `Rm ${r.id}`);
  const { newest, oldest } = installFacts(s, data.MODELS);
  const flagged = disc.forSalon(s.code);
  const salonMeta = data.meta?.salons?.[s.code];
  return (
    <>
      {editMode && salonMeta ? <SalonEditor s={s} meta={salonMeta} /> : null}
      {flagged.length ? (
        <div className="note" data-hub-addition="" style={{ marginTop: 0, marginBottom: 14 }}>
          <b>{flagged.length} record{flagged.length === 1 ? "" : "s"} awaiting confirmation</b> at this salon: the newer page and the source files disagree,
          or the source is out of date.{" "}
          <button type="button" onClick={() => setTab("gaps")} style={{ color: "var(--accent)", fontWeight: 600 }}>
            See the details →
          </button>
        </div>
      ) : null}
      <div className="grid tiles" style={{ marginBottom: 18 }}>
        <Tile label="Rooms" n={c.rooms} d="numbered rooms" />
        <Tile label="UV beds" n={c.uv} d="Levels 1–4" />
        <Tile label="Spray" n={c.spray} d="Versa Pro booths" />
        <Tile label="Spa" n={c.spa} d={`devices in ${c.spaRooms} room${c.spaRooms === 1 ? "" : "s"}`} />
        {c.empty ? <Tile label="Empty" n={c.empty} d="rooms with no equipment" /> : null}
        <Tile label="Footprint" n={s.sqft ? s.sqft : "—"} d="square feet" />
      </div>
      <div className="grid two">
        <div className="card">
          <h3>Equipment mix</h3>
          <div className="tbl-wrap">
            <table className="dims stack-phone">
              <thead>
                <tr>
                  <th>Level</th>
                  <th>Qty</th>
                  <th>Rooms</th>
                  <th>Model</th>
                </tr>
              </thead>
              <tbody>
                {ORDER.map((k) => {
                  const rs = rooms.filter((r) => r.level === k);
                  if (!rs.length) return null;
                  const names = [...new Set(rs.flatMap((r) => equip(r, data.MODELS).map((e) => e.m.name)))].join(", ");
                  return (
                    <RowButton key={k} onActivate={() => setTab("equipment")}>
                      <td data-label="Level">
                        <LevelChip level={k} withTag={false} />
                      </td>
                      <td className="dim" data-label="Qty">{rs.length}</td>
                      <td className="wide" data-label="Rooms">
                        Rm{" "}
                        {rs
                          .map((r) => r.id!)
                          .sort((a, b) => Number(a) - Number(b))
                          .join(", ")}
                      </td>
                      <td className="wide" data-label="Model">{names}</td>
                    </RowButton>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <h3>Quick facts</h3>
          <dl className="kv">
            <dt>Address</dt>
            <dd>{s.address || "—"}</dd>
            <dt>Phone</dt>
            <dd>{s.phone || "—"}</dd>
            <dt>Square feet</dt>
            <dd>{s.sqft || "not on sheet"}</dd>
            {newest.length ? (
              <>
                <dt>Recent installs</dt>
                <dd>
                  {newest.map((t, i) => (
                    <span key={i}>
                      {i ? <br /> : null}
                      {t}
                    </span>
                  ))}
                </dd>
              </>
            ) : null}
            {oldest.length ? (
              <>
                <dt>Oldest on record</dt>
                <dd>{oldest[0].t}</dd>
              </>
            ) : null}
            <dt>TVs</dt>
            <dd>
              <TvText s={s} />
            </dd>
            <dt>Support rooms</dt>
            <dd>{util.join(", ") || "—"}</dd>
            {s.removed.length ? (
              <>
                <dt>Off-floor beds</dt>
                <dd>{s.removed.length} listed as removed or in storage (see Equipment)</dd>
              </>
            ) : null}
          </dl>
          {s.gaps.length ? (
            <div className="note">
              <b>
                {s.gaps.length} data gap{s.gaps.length === 1 ? "" : "s"}
              </b>{" "}
              on this salon&apos;s sheet.{" "}
              <button type="button" onClick={() => setTab("gaps")} style={{ color: "var(--accent)", fontWeight: 600 }}>
                See the list →
              </button>
            </div>
          ) : (
            <div className="note">No data gaps found on this sheet.</div>
          )}
        </div>
      </div>
    </>
  );
}

function Tile({ label, n, d, nStyle }: { label: string; n: ReactNode; d: ReactNode; nStyle?: CSSProperties }) {
  return (
    <div className="tile">
      <div className="eyebrow">{label}</div>
      <div className="n" style={nStyle}>
        {n}
      </div>
      <div className="d">{d}</div>
    </div>
  );
}
export { Tile };

const roomKey = (r: Room) => (r.id || r.label || "") as string;

function FloorPlan({ s }: { s: Salon }) {
  const { data, room, showRoom, disc, editMode } = useSalon();
  const geo = planGeometry(s);
  const first = s.rooms.find(isBedRoom);
  const selected = room && s.rooms.some((r) => roomKey(r) === room) ? room : (first?.id ?? null);
  return (
    <>
      <div className="legend" style={{ marginBottom: 12 }}>
        {ORDER.map((k) => (
          <LevelChip key={k} level={k} />
        ))}
        <span className="chip">
          <i style={{ background: "var(--surface-2)", border: "1px solid var(--line-strong)" }}></i>Support rooms
        </span>
        <span className="chip">
          <i style={{ background: "var(--empty)", border: "1px dashed var(--line-strong)" }}></i>Empty
        </span>
      </div>
      <div className="plan-wrap">
        <div>
          <div className="plan">
            <svg viewBox={geo.viewBox} role="group" aria-label={`Floor plan of ${s.name}`} style={cssVar("--plan-w", Math.round(geo.width))}>
              <rect className="wall" x={geo.wall.x} y={geo.wall.y} width={geo.wall.w} height={geo.wall.h} />
              {geo.doors.map(({ door, bar, cx, cy }, i) => (
                <g key={`d${i}`}>
                  <rect className="door" x={bar.x} y={bar.y} width={bar.w} height={bar.h} rx={bar.rx} />
                  <text className="doorlbl" x={cx} y={cy + 4} textAnchor="middle">
                    {door.label}
                  </text>
                </g>
              ))}
              {s.rooms.map((r, i) => (
                <PlanRoom key={`r${i}`} r={r} selected={roomKey(r) === selected} onSelect={() => showRoom(roomKey(r))} flags={disc.forRoom(s.code, r.id)} />
              ))}
              {s.fixtures.map((f, i) => {
                const w = fixtureBoxWidth(f.key);
                return (
                  <g key={`f${i}`}>
                    <title>{f.what}</title>
                    <rect className="fixbox" x={f.x - w / 2} y={f.y - 7} width={w} height={14} rx={3} />
                    <text className="fix" x={f.x} y={f.y + 3.5} textAnchor="middle">
                      {f.key}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="plan-help">
            Rooms are placed where they sit on the original sheet map; not to scale. Click a room for its equipment, serial, dimensions and lamp specs. Small boxes are
            fixtures: EX exit sign, E emergency light, F fire extinguisher, T thermostat, S security keypad, M modem, R router, OD Omada, mw water shut-off.
          </div>
        </div>
        <div className="detail" id="detail">
          <RoomDetail s={s} id={selected} models={data.MODELS} />
        </div>
      </div>
      {editMode ? <RoomTools s={s} /> : null}
    </>
  );
}

function PlanRoom({ r, selected, onSelect, flags }: { r: Room; selected: boolean; onSelect: () => void; flags: Discrepancy[] }) {
  const { data } = useSalon();
  const L = levelOf(r.level);
  const cls = r.level === "util" ? "util" : r.level === "empty" ? "empty" : "";
  const es = equip(r, data.MODELS);
  const lab = roomPlanLabel(r, es);
  const worst = worstStatus(flags);
  // The room's <title> (e.g. "Room 5 · Hot Pepper") is its accessible name, as SVG naming rules
  // provide; a flagged room adds an "awaiting confirmation" description.
  const descId = worst ? `stc-pend-${(r.id ?? r.label ?? "").replace(/\W+/g, "-")}` : undefined;
  return (
    <g
      className={`rm ${cls}${selected ? " sel" : ""}`}
      data-room={roomKey(r)}
      style={cssVar("--c", L.color)}
      tabIndex={0}
      role="button"
      aria-describedby={descId}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <rect x={r.x + 2} y={r.y + 2} width={Math.max(r.w - 4, 6)} height={Math.max(r.h - 4, 6)} rx={3} />
      <text className="num" x={r.x + r.w / 2} y={lab.numY} textAnchor="middle" style={lab.smallNum ? { fontSize: 11 } : undefined}>
        {lab.numText}
      </text>
      {lab.sub ? (
        <text className="lbl" style={{ fontSize: `${lab.fs.toFixed(1)}px` }} x={r.x + r.w / 2} y={lab.numY + 13} textAnchor="middle">
          {lab.sub}
        </text>
      ) : null}
      {lab.sub2 ? (
        <text className="lbl" style={{ fontSize: `${lab.fs.toFixed(1)}px` }} x={r.x + r.w / 2} y={lab.numY + 15 + lab.fs} textAnchor="middle">
          {lab.sub2}
        </text>
      ) : null}
      <title>{lab.title}</title>
      {worst ? (
        <g className={`pmark ${worst}`} data-hub-addition="">
          <desc id={descId}>Awaiting confirmation: {flags.map((d) => d.id).join(", ")}</desc>
          <circle cx={r.x + r.w - 9} cy={r.y + 9} r={6.5} />
          <text x={r.x + r.w - 9} y={r.y + 12.5} textAnchor="middle">
            !
          </text>
        </g>
      ) : null}
    </g>
  );
}

function RoomDetail({ s, id, models }: { s: Salon; id: string | null; models: SalonDataset["MODELS"] }) {
  const { disc, data, editMode } = useSalon();
  const r = id ? s.rooms.find((x) => roomKey(x) === id) : undefined;
  if (!r) return <div className="empty">Select a room on the plan.</div>;
  const roomRow = data.ids?.rooms?.[s.code]?.[s.rooms.indexOf(r)];
  const roomMeta = roomRow ? data.meta?.rooms?.[roomRow] : undefined;
  const es = equip(r, models);
  const flags = disc.forRoom(s.code, r.id);
  return (
    <>
      <div className="rmtitle">
        <h3>{r.id ? "Room " + r.id : r.label}</h3>
        {r.id && r.level !== "util" ? <LevelChip level={r.level} /> : null}
        {r.label && r.id ? <span className="chip">{r.label}</span> : null}
        {flags.length ? <PendBadge items={flags} /> : null}
      </div>
      {roomRow ? <LastEdited id={roomRow} meta={roomMeta} /> : null}
      <dl className="kv">
        <dt>Dimensions</dt>
        <dd>{r.dims ? r.dims : <span style={ink3}>Not on sheet</span>}</dd>
        {r.inactive ? (
          <>
            <dt>Status</dt>
            <dd>Marked inactive on the map</dd>
          </>
        ) : null}
        {r.mapDesc && !es.length ? (
          <>
            <dt>On map as</dt>
            <dd>{r.mapDesc}</dd>
          </>
        ) : null}
      </dl>
      {r.id && !es.length && r.level !== "util" && r.level !== "empty" ? <div className="note">No equipment or serial listed for this room on the sheet.</div> : null}
      {r.level === "empty" ? <div className="note">Empty room per the sheet map.</div> : null}
      {editMode && roomRow && roomMeta ? <RoomEditor r={r} rowId={roomRow} meta={roomMeta} /> : null}
      {flags.map((d) => (
        <PendBox key={d.id} d={d} room={r} models={models} />
      ))}
      {es.map((e, i) => (
        <div key={i}>
          <hr />
          <div className="model">
            {e.m.name}
            {e.variant ? (
              <>
                {" "}
                <span style={{ fontWeight: 400, color: "var(--ink-3)" }}>{e.variant}</span>
              </>
            ) : null}
          </div>
          <div className="maker">{e.m.maker}</div>
          <dl className="kv" style={{ marginTop: 8 }}>
            <dt>Serial</dt>
            <dd className="mono">{e.sn ? e.sn : <span style={{ color: "var(--warn)" }}>not on sheet</span>}</dd>
            {e.time ? (
              <>
                <dt>Session</dt>
                <dd>{e.time}</dd>
              </>
            ) : null}
            {e.installed ? (
              <>
                <dt>Installed</dt>
                <dd>{e.installed}</dd>
              </>
            ) : null}
            {e.mfg ? (
              <>
                <dt>Manufactured</dt>
                <dd>{e.mfg}</dd>
              </>
            ) : null}
            {e.article ? (
              <>
                <dt>Article #</dt>
                <dd className="mono">{e.article}</dd>
              </>
            ) : null}
            {e.notes && e.notes.length ? (
              <>
                <dt>Notes</dt>
                <dd>{e.notes.join(" · ")}</dd>
              </>
            ) : null}
          </dl>
          <LampTable m={e.m} />
        </div>
      ))}
      <RoomBreakers s={s} r={r} />
    </>
  );
}

function EquipmentPanel({ s }: { s: Salon }) {
  const { data, goRoom, disc, editMode } = useSalon();
  const rooms = s.rooms.filter((r) => r.id);
  // Row ids behind the rooms and beds (database source only), for editing.
  const roomIds = data.ids?.rooms?.[s.code];
  const bedIds = data.ids?.room_equipment?.[s.code];
  const bedCount = s.rooms.reduce((n, r) => n + (r.equip?.length ?? 0), 0);
  const salonLevel = disc.forSalon(s.code).filter((d) => d.area === "equipment" && !(d.rooms ?? []).some((x) => x.salon === s.code));
  return (
    <>
      {salonLevel.map((d) => (
        <PendBox key={d.id} d={d} />
      ))}
      {ORDER.map((k) => {
        const rs = rooms.filter((r) => r.level === k).sort(byRoomId);
        if (!rs.length) return null;
        const L = LEVELS[k];
        const times = [...new Set(rs.flatMap((r) => equip(r, data.MODELS).map((e) => e.time).filter(Boolean)))].join(" / ");
        return (
          <div className="level-block" key={k}>
            <div className="level-head" style={cssVar("--c", L.color)}>
              <div className="bar"></div>
              <h3>
                {L.name}
                {L.tag ? (
                  <>
                    {" "}
                    <span style={{ fontWeight: 500, color: "var(--ink-3)" }}>· {L.tag}</span>
                  </>
                ) : null}
              </h3>
              <span className="meta">
                {rs.length} room{rs.length > 1 ? "s" : ""}
                {times ? ` · ${times}` : ""}
              </span>
            </div>
            <div className="eq-grid">
              {rs.flatMap((r) => {
                const es = equip(r, data.MODELS);
                const flags = disc.forRoom(s.code, r.id);
                if (!es.length)
                  return [
                    <div className="eq" style={cssVar("--c", L.color)} key={`${r.id}-none`}>
                      <div className="top">
                        <div className="rm">
                          Rm {r.id}
                          <small>{r.dims || "dimensions not on sheet"}</small>
                        </div>
                      </div>
                      <div className="model">{r.mapDesc || "On map, no bed listed"}</div>
                      <div className="sn">
                        <span className="missing">No equipment or serial on the sheet</span>
                      </div>
                      <button type="button" className="goto" onClick={() => goRoom(r.id!)}>
                        View on floor plan →
                      </button>
                    </div>,
                  ];
                const roomIdx = s.rooms.indexOf(r);
                return es.map((e, i) => {
                  const bedId = bedIds?.[roomIdx]?.[i];
                  const bedMeta = bedId ? data.meta?.room_equipment?.[bedId] : undefined;
                  return (
                  <div className="eq" style={cssVar("--c", L.color)} key={bedId ?? `${r.id}-${i}`}>
                    <div className="top">
                      <div className="rm">
                        Rm {r.id}
                        <small>{r.dims || "dimensions not on sheet"}</small>
                      </div>
                      {e.time ? <div className="time">{e.time}</div> : null}
                    </div>
                    <div className="model">
                      {e.m.name}
                      {e.variant ? (
                        <>
                          {" "}
                          <span style={{ fontWeight: 400, color: "var(--ink-3)" }}>{e.variant}</span>
                        </>
                      ) : null}
                    </div>
                    <div className="maker">{e.m.maker}</div>
                    <div className="sn">
                      SN {e.sn ? <span className="mono">{e.sn}</span> : <span className="missing">not on sheet</span>}
                    </div>
                    {e.installed ? <div className="extra">Installed {e.installed}</div> : null}
                    {e.mfg ? <div className="extra">Manufactured {e.mfg}</div> : null}
                    {e.notes && e.notes.length ? <div className="extra">{e.notes.join(" · ")}</div> : null}
                    {flags.length ? (
                      <div style={{ marginTop: 8 }}>
                        <PendBadge items={flags} />
                      </div>
                    ) : null}
                    {bedId ? <LastEdited id={bedId} meta={bedMeta} /> : null}
                    {editMode && bedId && bedMeta ? <BedEditor id={bedId} bed={e} meta={bedMeta} models={data.MODELS} /> : null}
                    <button type="button" className="goto" onClick={() => goRoom(r.id!)}>
                      View on floor plan →
                    </button>
                  </div>
                  );
                });
              })}
            </div>
          </div>
        );
      })}
      <EmptyRoomFlags s={s} />
      {editMode ? <BedTools s={s} roomIds={roomIds} models={data.MODELS} bedCount={bedCount} /> : null}
      {s.removed.length ? (
        <div className="level-block">
          <div className="level-head" style={cssVar("--c", "var(--room)")}>
            <div className="bar"></div>
            <h3>Removed or off-floor</h3>
            <span className="meta">{s.removed.length} listed on the sheet outside the active bed list</span>
          </div>
          {s.removedNote ? (
            <div className="note" style={{ margin: "0 0 10px" }}>
              {s.removedNote}
            </div>
          ) : null}
          <div className="tbl-wrap">
            <table className="dims stack-phone">
              <thead>
                <tr>
                  <th>Was in</th>
                  <th>Serial</th>
                  <th>Level color</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {s.removed.map((x, i) => (
                  <tr key={i}>
                    <td className="num" data-label="Was in">Rm {x.rm}</td>
                    <td className="mono" data-label="Serial">{x.sn || "—"}</td>
                    <td data-label="Level color">{LEVELS[x.level as keyof typeof LEVELS] ? <LevelChip level={x.level} withTag={false} /> : "—"}</td>
                    <td className="wide" data-label="Note">{x.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      <div className="note" style={{ maxWidth: 720 }}>
        Lamp specs for each model are in the room detail on the Floor Plan tab, and on the Bed Models &amp; Lamps page under Portfolio.
      </div>
    </>
  );
}

/** Hub addition: rooms emptied by the newer page are not in any level list, so flag them here. */
function EmptyRoomFlags({ s }: { s: Salon }) {
  const { disc, goRoom } = useSalon();
  const rooms = s.rooms.filter((r) => r.id && r.level === "empty" && disc.forRoom(s.code, r.id).length);
  if (!rooms.length) return null;
  return (
    <div className="level-block" data-hub-addition="">
      <div className="level-head" style={cssVar("--c", "var(--empty)")}>
        <div className="bar"></div>
        <h3>Shown empty, awaiting confirmation</h3>
        <span className="meta">The source sheet lists equipment in these rooms</span>
      </div>
      <div className="eq-grid">
        {rooms.map((r) => (
          <div className="eq" style={cssVar("--c", "var(--empty)")} key={r.id}>
            <div className="top">
              <div className="rm">
                Rm {r.id}
                <small>{r.dims || "dimensions not on sheet"}</small>
              </div>
            </div>
            <div className="model">Empty (newer page)</div>
            <div style={{ marginTop: 8 }}>
              <PendBadge items={disc.forRoom(s.code, r.id)} />
            </div>
            <button type="button" className="goto" onClick={() => goRoom(r.id!)}>
              View on floor plan →
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Dimensions({ s }: { s: Salon }) {
  const { data, goRoom, editMode } = useSalon();
  const rows = s.rooms.slice().sort((a, b) => (a.id ? parseInt(a.id, 10) : 999) - (b.id ? parseInt(b.id, 10) : 999));
  return (
    <>
      {editMode ? (
        <div className="note" data-hub-addition="" data-testid="dims-edit-hint" style={{ marginTop: 0, marginBottom: 12 }}>
          To change a room&apos;s dimensions, level, label or position, click its row and use <b>Edit this room</b> on the Floor Plan tab.
        </div>
      ) : null}
      <div className="tbl-wrap">
        <table className="dims stack-phone">
          <thead>
            <tr>
              <th>Room</th>
              <th>Dimensions</th>
              <th>Level</th>
              <th>Equipment</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const es = equip(r, data.MODELS);
              return (
                <RowButton key={i} onActivate={() => goRoom(roomKey(r))}>
                  <td className="num" data-label="Room">{r.id ? r.id : r.label}</td>
                  <td className="dim" data-label="Dimensions">{r.dims ? r.dims : <span style={ink3}>—</span>}</td>
                  <td data-label="Level">
                    {r.level === "util" ? (
                      <span style={ink3}>Support{r.label && r.id ? " · " + r.label : ""}</span>
                    ) : r.level === "empty" ? (
                      <span style={ink3}>Empty</span>
                    ) : (
                      <LevelChip level={r.level} withTag={false} />
                    )}
                  </td>
                  <td className="wide" data-label="Equipment">{es.map((e) => e.m.name).join(" + ") || r.mapDesc || ""}</td>
                </RowButton>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="note" style={{ maxWidth: 720, marginTop: 14 }}>
        Dimensions are as written on the sheet. Click a row to see the room on the plan.
      </div>
    </>
  );
}

function Systems({ s }: { s: Salon }) {
  const { data, editMode } = useSalon();
  const cards = systemCards(s);
  return (
    <>
      <div className="sys-grid">
        {cards.map((c) =>
          c.key === "TV" ? (
            <div className="sys" key={c.key}>
              <div className="key">TV</div>
              <div className="what">TVs</div>
              <div className="where">
                <TvText s={s} />
                {c.n ? ` · ${c.n} marked on the map` : ""}
              </div>
            </div>
          ) : (
            <div className="sys" key={c.key}>
              <div className="key">{c.key}</div>
              <div className="what">{c.what}</div>
              <div className="where">
                {c.n ? `${c.n} marked on the map` : <span style={{ color: "var(--warn)" }}>In legend, not placed on the map</span>}
                {c.legend ? (
                  <>
                    {" · "}
                    <span style={ink3}>{c.legend}</span>
                  </>
                ) : null}
              </div>
            </div>
          ),
        )}
      </div>
      <div className="note" style={{ maxWidth: 720, marginTop: 14 }}>
        Counts come from markers on the sheet map; the legend text is copied as written (for example &quot;Fire Ext(2) SpSys&quot; means two extinguishers and a
        sprinkler system).
      </div>
      {editMode ? <SafetyEditor s={s} data={data} /> : null}
    </>
  );
}

function Hvac({ s }: { s: Salon }) {
  const { data, today, disc, editMode } = useSalon();
  // Each unit keeps the id of the database row behind it (same order as the list), for editing.
  const rowIds = data.ids?.hvac_units?.[s.code];
  const units = (s.hvac ?? [])
    .map((u, i) => ({ ...u, rowId: rowIds?.length === s.hvac.length ? rowIds[i] : undefined }))
    .sort((a, b) => Number(a.retired) - Number(b.retired) || a.pos.localeCompare(b.pos));
  const st = hvacStats(s, today);
  if (!units.length)
    return (
      <>
        <div className="soon-card">
          <span className="tag">No data</span>
          <h3>HVAC</h3>
          <p>No units for this salon in the asset export.</p>
        </div>
        {editMode ? (
          <>
            <AddHvacUnit code={s.code} />
            <RemovedUnits code={s.code} count={0} />
          </>
        ) : null}
      </>
    );
  const average = avg(st.ages);
  const L = data.LEASES[s.code];
  const Q = L?.quick;
  const minTons = s.leaseMinTons;
  const perTon = sqftPerTon(s.sqft, st.tons);
  return (
    <>
      {Q?.service ? (
        <div className="card" style={{ marginBottom: 18 }}>
          <h3>Who pays, per the lease</h3>
          <div className="who" style={{ marginBottom: 10 }}>
            <div>
              <div className="k">Routine service &amp; repairs</div>
              <div className={`v ${whoClass(Q.service)}`}>{Q.service}</div>
            </div>
            <div>
              <div className="k">Replacement</div>
              <div className={`v ${whoClass(Q.replacement)}`}>{Q.replacement}</div>
            </div>
            <div>
              <div className="k">Our limit</div>
              <div className="v">{Q.limit}</div>
            </div>
            <div>
              <div className="k">Required of us</div>
              <div className="v" style={{ fontWeight: 400, fontSize: 13.5 }}>
                {Q.required}
              </div>
            </div>
          </div>
          {Q.callFirst ? (
            <div className="callout" style={{ marginBottom: 0 }}>
              <b>Call first / before you spend:</b> {Q.callFirst}
            </div>
          ) : null}
          {minTons ? (
            <div className="note" style={{ marginTop: 10 }}>
              <b>Lease tonnage check:</b> the lease sets {minTons.note}; the asset export shows {st.tons} tons installed
              {st.tons < minTons.tons ? (
                <>
                  {" — "}
                  <span style={{ color: "var(--warn)", fontWeight: 600 }}>{(minTons.tons - st.tons).toFixed(1)} tons short</span>
                </>
              ) : (
                " — meets it"
              )}
              .
            </div>
          ) : null}
          <div style={{ fontSize: 12.5, color: "var(--ink-3)", marginTop: 8 }}>
            Full lease detail, CAM terms and the gaps list:{" "}
            <Link href={stcLeaseHref(s.code)} style={{ fontWeight: 600 }} data-testid="hvac-lease-link">
              Leases → STC Lease Book →
            </Link>
          </div>
        </div>
      ) : null}
      <div className="grid tiles" style={{ marginBottom: 18 }}>
        <Tile label="Rooftop units" n={st.n} d={`active${units.length > st.n ? ` · ${units.length - st.n} retired` : ""}`} />
        <Tile label="Total cooling" n={fmtTons(st.tons)} d={`tons${perTon != null ? ` · ${perTon} sq ft per ton` : ""}`} />
        <Tile label="Average age" n={average ?? "—"} d="years, by manufacture date" />
        <Tile label="15+ years" n={st.old} d="units past typical RTU life" nStyle={st.old ? { color: "var(--warn)" } : undefined} />
      </div>
      {editMode ? <AddHvacUnit code={s.code} /> : null}
      <div className="hv-grid">
        {units.map((u) => {
          const age = hvacAge(u, today);
          const old = age != null && age >= 15;
          const flags = disc.forHvac(u.tag);
          return (
            <div className={`hv ${u.retired ? "retired" : old ? "old" : ""}`} key={u.rowId ?? u.tag}>
              <div className="top">
                <div className="pos">
                  {u.pos}
                  <small>{u.tag}</small>
                </div>
                {u.tons ? (
                  <div className="tons">
                    {fmtTons(u.tons)}
                    <small> TON</small>
                  </div>
                ) : null}
              </div>
              <div className="model">{u.make ? `${u.make} ${u.model}` : <span style={{ color: "var(--warn)" }}>Make / model not recorded</span>}</div>
              <div className="maker">{[u.type, u.duct ? u.duct + "ed" : "", u.fuel ? u.fuel + " heat" : "", u.where].filter(Boolean).join(" · ")}</div>
              <div className="sn" style={{ marginTop: 8, fontSize: 13, color: "var(--ink-2)" }}>
                SN{" "}
                {u.sn ? (
                  <span className="mono" style={{ color: "var(--ink)" }}>
                    {u.sn}
                  </span>
                ) : (
                  <span style={{ color: "var(--warn)", fontWeight: 600 }}>not recorded</span>
                )}
              </div>
              {u.mfg ? (
                <span className="age">
                  Mfg {u.mfg} · {age} yr{age === 1 ? "" : "s"}
                </span>
              ) : (
                <span className="age">Manufacture date unknown</span>
              )}
              {u.installed ? (
                <div className="extra" style={{ fontSize: 12.5, color: "var(--ink-3)", marginTop: 6 }}>
                  Installed {u.installed}
                </div>
              ) : null}
              {u.retired ? (
                <div className="extra" style={{ fontSize: 12.5, color: "var(--ink-3)", marginTop: 6 }}>
                  Retired {u.retiredDate}
                </div>
              ) : null}
              {flags.length ? (
                <div style={{ marginTop: 8 }}>
                  <PendBadge items={flags} />
                </div>
              ) : null}
              {u.rowId ? <LastEdited id={u.rowId} meta={data.meta?.hvac_units?.[u.rowId]} /> : null}
              {editMode && u.rowId && data.meta?.hvac_units?.[u.rowId] ? <HvacEditor id={u.rowId} unit={u} meta={data.meta.hvac_units[u.rowId]} /> : null}
            </div>
          );
        })}
      </div>
      {editMode ? <RemovedUnits code={s.code} count={units.length} /> : null}
      {units.flatMap((u) => disc.forHvac(u.tag)).filter((d, i, a) => a.indexOf(d) === i).map((d) => <PendBox key={d.id} d={d} />)}
      <div className="note" style={{ maxWidth: 820, marginTop: 14 }}>
        From the asset export dated Oct 6, 2026. Units are all gas-heat rooftop units unless noted. Orange cards are 15 years or older by manufacture date; retired
        units are kept for history. Filter sizes, belts and replacement budgets are blank in the export and will show here once they&apos;re filled in.
      </div>
    </>
  );
}

/** The room in this salon that a discrepancy points at, if any. */
const roomFor = (s: Salon, d: Discrepancy) => {
  const ref = d.rooms?.find((x) => x.salon === s.code);
  return ref ? s.rooms.find((r) => r.id === ref.room) : undefined;
};

function Gaps({ s }: { s: Salon }) {
  const { disc, data, openSalon, editMode, gapItems } = useSalon();
  const items = gapItems?.[s.code];
  const flags = disc.forSalon(s.code);
  const labelRooms = s.rooms.filter((r) => r.mapLabel).length;
  return (
    <>
      {s.gaps.length ? (
        <>
          <ul className="gaps">
            {s.gaps.map((g, i) => (
              <li key={i}>
                {g}
                {editMode && (items?.[i]?.kind === "import" || items?.[i]?.kind === "note") ? <MarkResolved code={s.code} gap={g} /> : null}
              </li>
            ))}
          </ul>
          <div className="note" style={{ maxWidth: 820, marginTop: 14 }}>
            Send the answers to Marissa so the source sheet can be updated. Anything that needs a walk-through is worth batching with the wiring survey.
          </div>
        </>
      ) : (
        <ul className="gaps">
          <li className="ok">Nothing missing on this sheet.</li>
        </ul>
      )}
      <ResolvedFindings s={s} />
      {editMode && items ? <GapEditor s={s} data={data} items={items} /> : null}
      {flags.length || labelRooms || s.baselineGaps ? (
        <div data-hub-addition="" style={{ marginTop: 22, maxWidth: 820 }}>
          <h3 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Awaiting confirmation</h3>
          {flags.map((d) => (
            <PendBox key={d.id} d={d} room={roomFor(s, d)} models={data.MODELS} actions={<RegisterActions d={d} />} />
          ))}
          {labelRooms ? (
            <div className="note">
              {labelRooms} spa room label{labelRooms === 1 ? "" : "s"} on the floor plan come from the newer page; the naming is pending confirmation (D-11).{" "}
              <button type="button" style={{ color: "var(--accent)", fontWeight: 600 }} onClick={() => openSalon("PORTFOLIO", "allgaps")}>
                All items →
              </button>
            </div>
          ) : null}
          {s.baselineGaps ? (
            <details className="more">
              <summary>Gap list in the source build (before the newer page&apos;s changes)</summary>
              <ol>
                {s.baselineGaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ol>
            </details>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** One salon's lease. Shown in Leases → STC Lease Book (it was the Lease tab of Salon Details). */
export function LeasePanel({ s }: { s: Salon }) {
  const { data, today, disc, editMode } = useSalon();
  const L = data.LEASES[s.code];
  if (!L)
    return (
      <div className="soon-card">
        <span className="tag">No data</span>
        <h3>Lease</h3>
        <p>No lease record for this salon in the Lease Portfolio Master.</p>
      </div>
    );
  const dl = daysTo(L.expires, today);
  const dn = daysTo(L.noticeDeadline, today);
  const H = L.hvacLease,
    C = L.cam,
    D = L.directory,
    Q = L.quick,
    SV = L.service;
  const flags = disc.forSalon(s.code).filter((d) => d.area === "lease");
  const leaseMeta = data.meta?.leases?.[s.code];
  return (
    <>
      {editMode && leaseMeta ? <LeaseEditor code={s.code} lease={L} meta={leaseMeta} /> : null}
      {editMode ? <LeaseDocsEditor code={s.code} docs={L.documents} data={data} /> : null}
      <LastEdited id={s.code} meta={leaseMeta} />
      {flags.map((d) => (
        <PendBox key={d.id} d={d} />
      ))}
      <div className="grid tiles" style={{ marginBottom: 18 }}>
        <div className="tile">
          <div className="eyebrow">Term expires</div>
          <div className="n" style={{ fontSize: 22 }}>
            {fmtDate(L.expires)}
          </div>
          <div className="d" style={dl != null && dl < 365 ? { color: "var(--warn)", fontWeight: 600 } : undefined}>
            {dl == null ? "" : dl < 0 ? `${-dl} days into holdover` : `${dl} days left`}
          </div>
        </div>
        <div className="tile">
          <div className="eyebrow">Status</div>
          <div style={{ margin: "10px 0 4px" }}>
            <StatusPill status={L.status} />
          </div>
          <div className="d">{L.owner || ""}</div>
        </div>
        <div className="tile">
          <div className="eyebrow">Next notice deadline</div>
          <div className="n" style={{ fontSize: 22 }}>
            {L.noticeDeadline ? fmtDate(L.noticeDeadline) : "—"}
          </div>
          <div className="d">{dn != null ? daysText(dn) : "no option to exercise"}</div>
        </div>
        <div className="tile">
          <div className="eyebrow">Premises</div>
          <div className="n" style={{ fontSize: 22 }}>
            {(L.share || "").split("/")[0].trim() || "—"}
          </div>
          <div className="d">{(L.share || "").split("/").slice(1).join("/").trim() || "share not stated"}</div>
        </div>
      </div>
      <div className="card edge" style={{ marginBottom: 14, ...cssVar("--edge", /ACTION/.test(L.status) ? "var(--l4)" : "var(--accent)") }}>
        <h3>What needs doing</h3>
        <p>{L.requiredAction}</p>
        <dl className="kv" style={{ marginTop: 6 }}>
          <dt>Options remaining</dt>
          <dd>{L.options}</dd>
        </dl>
      </div>
      <div className="lease-grid">
        <div className="card">
          <h3>Landlord &amp; property manager</h3>
          <dl className="kv">
            <dt>Center</dt>
            <dd>{L.center || "—"}</dd>
            <dt>Landlord</dt>
            <dd>{D.landlordOfRecord || L.landlord}</dd>
            <dt>Manager / agent</dt>
            <dd>{D.manager || "—"}</dd>
            <dt>Ownership chain</dt>
            <dd>{D.chain || "—"}</dd>
          </dl>
          {D.issues ? (
            <div className="note" style={{ marginTop: 10 }}>
              <b>Notice &amp; records{D.priority ? ` · ${D.priority}` : ""}:</b> {D.issues}
            </div>
          ) : null}
        </div>
        <div className="card">
          <h3>CAM &amp; cost controls</h3>
          <dl className="kv">
            <dt>Structure</dt>
            <dd>{C.structure || "—"}</dd>
            <dt>Pro rata share</dt>
            <dd>{C.share || "—"}</dd>
            <dt>Cap</dt>
            <dd>{C.cap || "—"}</dd>
            <dt>Admin / mgmt fee</dt>
            <dd>{C.adminFee || "—"}</dd>
            <dt>Roof &amp; structural in CAM?</dt>
            <dd>{C.roofInCam || "—"}</dd>
            <dt>Exclusion list</dt>
            <dd>{C.exclusions || "—"}</dd>
            <dt>Audit right</dt>
            <dd>{C.audit || "—"}</dd>
            <dt>Objection deadline</dt>
            <dd>{C.objection || "—"}</dd>
          </dl>
          {C.risk ? (
            <div className="note" style={{ marginTop: 10 }}>
              <b>Biggest cost-control risk:</b> {C.risk}
            </div>
          ) : null}
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>HVAC under this lease</h3>
        <div className="who">
          <div>
            <div className="k">Routine service &amp; repairs</div>
            <div className={`v ${whoClass(Q.service)}`}>{Q.service || "—"}</div>
          </div>
          <div>
            <div className="k">Replacement</div>
            <div className={`v ${whoClass(Q.replacement)}`}>{Q.replacement || "—"}</div>
          </div>
          <div>
            <div className="k">Our limit</div>
            <div className="v">{Q.limit || "—"}</div>
          </div>
          <div>
            <div className="k">Required cadence</div>
            <div className="v">{SV.cadence || "—"}</div>
          </div>
        </div>
        {Q.callFirst ? (
          <div className="callout">
            <b>Before you spend:</b> {Q.callFirst}
          </div>
        ) : null}
        <dl className="kv">
          <dt>Who maintains</dt>
          <dd>{H.maintains || "—"}</dd>
          <dt>Who repairs</dt>
          <dd>{H.repairs || "—"}</dd>
          <dt>Who replaces</dt>
          <dd>{H.replaces || "—"}</dd>
          <dt>How it&apos;s paid</dt>
          <dd>{H.costPaidBy || "—"}</dd>
          <dt>Cap / cost-share</dt>
          <dd>{H.cap || "—"}</dd>
          <dt>Service required</dt>
          <dd>{H.frequency || "—"}</dd>
          <dt>Reporting / proof</dt>
          <dd>
            {SV.reporting || "—"}
            {SV.risk ? (
              <>
                {" · "}
                <span style={ink3}>{SV.risk}</span>
              </>
            ) : null}
          </dd>
          <dt>Governing sections</dt>
          <dd style={{ color: "var(--ink-3)", fontSize: 13 }}>{H.governing || "—"}</dd>
        </dl>
        {H.gaps && H.gaps.length ? (
          <details className="more">
            <summary>Gaps &amp; risks in this lease · {H.gaps.length}</summary>
            <ol>
              {H.gaps.map((g, i) => (
                <li key={i}>{g}</li>
              ))}
            </ol>
          </details>
        ) : null}
      </div>
      <div className="note" style={{ maxWidth: 900, marginTop: 14 }}>
        From {data.LEASE_META.source || "the lease administration workbook"}. Day counts are computed live from the stated dates; everything else is as written in that
        file, so a renewal signed after Sep 11, 2026 won&apos;t show here until the master is updated.
      </div>
    </>
  );
}

/** One salon's lease documents and uploaded files. Shown in Leases → STC Lease Book (it was the Documents tab of Salon Details). */
export function LeaseDocsPanel({ s }: { s: Salon }) {
  const { data, disc, filesEnabled } = useSalon();
  const docs = data.LEASES[s.code]?.documents ?? [];
  return (
    <div className="card" style={{ maxWidth: 900 }}>
      <h3>Lease documents on file · {docs.length}</h3>
      {docs.length ? (
        <ul className="doclist">
          {docs.map((f) => (
            <li key={f}>
              <span className="ft">{docTag(f)}</span>
              <span>
                {f.replace(/^Updates\//, "").replace(/\s{2,}/g, " ")}
                {f.startsWith("Updates/") ? (
                  <>
                    {" "}
                    <span style={ink3}>(Updates folder)</span>
                  </>
                ) : null}
                <PendBadge items={disc.forDocument(s.code, f)} style={{ marginLeft: 8 }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p style={ink3}>No documents found for this salon in the Leases folder.</p>
      )}
      <div className="note" style={{ marginTop: 12 }}>
        {filesEnabled
          ? `The names above come from ${data.LEASE_META.folder || "the Leases folder"}. Files uploaded to the Hub are listed below.`
          : `Files are kept in ${data.LEASE_META.folder || "the Leases folder"} and have not been uploaded to the Hub yet.`}{" "}
        Equipment manuals, permits, inspection reports and photos aren&apos;t collected yet.
      </div>
      {filesEnabled ? <UploadedFiles key={s.code} code={s.code} /> : null}
    </div>
  );
}

const SOON: Record<string, { title: string; text: string; items: string[] }> = {
  wiring: {
    title: "Electrical & Wiring",
    text: "Per-room electrical detail, drawn on the same floor plan.",
    items: [
      "Breaker panel location and circuit map by room",
      "Voltage / amperage per bed and dedicated circuits",
      "Disconnect and shut-off locations",
      "Ventilation and exhaust notes per room (HVAC units now have their own tab)",
    ],
  },
  vendors: {
    title: "Vendors",
    text: "Who to call for this location, by category. Landlord and property-manager contacts are in Leases → STC Lease Book.",
    items: [
      "Bed service and lamp supplier (KBL direct for the 7900)",
      "HVAC, plumbing, electrical",
      "Cleaning, laundry, pest control",
      "Internet / Omada, security, POS",
      "Contact, account number, and last service date",
    ],
  },
};

function Soon({ k }: { k: string }) {
  const v = SOON[k];
  return (
    <div className="soon-card">
      <span className="tag">Not built yet</span>
      <h3>{v.title}</h3>
      <p>{v.text}</p>
      <p style={{ fontSize: 13, color: "var(--ink-3)" }}>Planned contents:</p>
      <ul>
        {v.items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}
