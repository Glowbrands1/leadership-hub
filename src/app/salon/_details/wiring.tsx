"use client";

/**
 * Electrical & Wiring: the breaker panels and circuits of a salon, and the breakers of one room (shown in the
 * room's detail on the Floor Plan). A faithful port of the "electrical & wiring" section of Marissa's page
 * (renderWiring, wirServes, wirFeeds, wirForRoom): same wording, same layout, same links.
 */
import { useState, type ReactNode } from "react";
import { equip } from "@/lib/salon/calc";
import type { Circuit, Room, Salon, SalonDataset } from "@/lib/salon/types";
import { useSalon } from "./SalonDetailsApp";

const wirBrk = (c: Circuit) => c.brk.join(" · ");
const isRestroom = (r: Room) => !r.id && /\bBR\b|restroom/i.test(r.label || "");

function Serves({ s, c }: { s: Salon; c: Circuit }) {
  const { goRoom, setTab } = useSalon();
  if (!c.rooms.length) return <span className="wir-muted">—</span>;
  const nums = c.rooms
    .filter((x) => /^\d+$/.test(x))
    .map(Number)
    .sort((a, b) => a - b);
  const other = c.rooms.filter((x) => !/^\d+$/.test(x));
  const parts: ReactNode[] = [];
  const link = (n: string, label: string = n) => (
    <button key={`go-${n}-${label}`} type="button" className="wir-link" onClick={() => goRoom(n)}>
      {label}
    </button>
  );
  if (nums.length) {
    const runs: [number, number][] = [];
    let a = nums[0];
    let b = nums[0];
    for (const n of nums.slice(1)) {
      if (n === b + 1) b = n;
      else {
        runs.push([a, b]);
        a = b = n;
      }
    }
    runs.push([a, b]);
    const out: ReactNode[] = [nums.length === 1 ? "Room " : "Rooms "];
    runs.forEach(([x, y], i) => {
      if (i) out.push(", ");
      if (x === y) out.push(link(String(x)));
      else if (y === x + 1) out.push(link(String(x)), ", ", link(String(y)));
      else out.push(link(String(x)), "–", link(String(y)));
    });
    parts.push(<span key="nums">{out}</span>);
  }
  other.forEach((x, i) => {
    if (x.startsWith("RTU:")) {
      parts.push(
        <button key={`rtu-${i}`} type="button" className="wir-link" onClick={() => setTab("hvac")}>
          {x.slice(4)} RTU
        </button>,
      );
      return;
    }
    const r = s.rooms.find((q) => !q.id && q.label === x);
    if (r) {
      parts.push(link(x));
      return;
    }
    if (x === "Restrooms") {
      const br = s.rooms.find(isRestroom);
      parts.push(br ? link(br.label!, "Restrooms") : <span key={`t-${i}`}>Restrooms</span>);
      return;
    }
    parts.push(<span key={`t-${i}`}>{x}</span>);
  });
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {i ? " · " : null}
          {p}
        </span>
      ))}
    </>
  );
}

function Feeds({ s, c, models }: { s: Salon; c: Circuit; models: SalonDataset["MODELS"] }) {
  if (c.desc === "Bed" && c.rooms.length === 1) {
    const r = s.rooms.find((x) => x.id === c.rooms[0]);
    if (r && r.level === "empty")
      return (
        <>
          Bed <span className="wir-muted">· room empty</span>
        </>
      );
    const es = r ? equip(r, models) : [];
    return es.length ? (
      <>
        Bed <span className="wir-muted">· {es.map((e) => e.m?.short || e.m?.name || e.model).join(" + ")}</span>
      </>
    ) : (
      <>Bed</>
    );
  }
  return <>{c.desc}</>;
}

/** The Electrical & Wiring tab (only for salons with an `electrical` section). */
export function Wiring({ s }: { s: Salon }) {
  const { data } = useSalon();
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState("");
  const E = s.electrical;
  if (!E) return null;
  const q = query.trim().toLowerCase();
  const flags = E.circuits.filter((c) => c.flag).length;
  const match = (c: Circuit) => {
    if (!q) return true;
    const rq = q.replace(/^(rm|room)\s*/, "");
    return (
      c.rooms.some((x) => x.toLowerCase() === rq || x.toLowerCase().includes(q)) ||
      [c.desc, c.label, c.flag, wirBrk(c), String(c.amps) + "a"].join(" ").toLowerCase().includes(q)
    );
  };
  return (
    <>
      <div className="wir-top">
        <div>
          <p className="wir-src">{E.source}</p>
          {E.contact ? <p className="wir-src">Electrician: {E.contact}</p> : null}
          {flags ? (
            <p className="wir-src">
              <span className="wir-qchip">{flags} to confirm</span> Rows marked in orange don&apos;t match between the schedule and the panel.
            </p>
          ) : null}
        </div>
        <div className="wir-tools">
          <select id="wirPanel" aria-label="Panel" value={panel} onChange={(e) => setPanel(e.target.value)}>
            <option value="">All panels</option>
            {E.panels.map((p) => (
              <option key={p.id} value={p.id}>
                Panel {p.id}
              </option>
            ))}
          </select>
          <input id="wirQ" type="search" placeholder="Search: rm 7, dryer, 60A…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search breakers" />
        </div>
      </div>
      <div className="wir-grid">
        {E.panels.map((p) => {
          if (panel && panel !== p.id) return null;
          const cs = E.circuits
            .filter((c) => c.panel === p.id && match(c))
            .sort((a, b) => (typeof a.brk[0] === "number" && typeof b.brk[0] === "number" ? a.brk[0] - b.brk[0] : 0));
          return (
            <section className="wir-panel" key={p.id} data-testid={`wir-panel-${p.id}`}>
              <div className="wir-head">
                <h3>Panel {p.id}</h3>
                <span className="wir-make">{[p.make, p.model].filter(Boolean).join(" · ")}</span>
              </div>
              <dl className="kv wir-kv">
                <dt>Rating</dt>
                <dd>{p.rating ? p.rating : <span style={{ color: "var(--warn)" }}>not on file</span>}</dd>
                <dt>Location</dt>
                <dd>{p.location ? p.location : <span style={{ color: "var(--warn)" }}>not on file</span>}</dd>
                <dt>Feeds</dt>
                <dd>{p.feeds || ""}</dd>
              </dl>
              <div className="tbl-wrap">
                <table className="dims wir-tbl">
                  <thead>
                    <tr>
                      <th>Breaker</th>
                      <th className="r">Amps</th>
                      <th>Poles</th>
                      <th>Serves</th>
                      <th>What it feeds</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cs.length ? (
                      cs.map((c, i) => (
                        <tr key={i} className={c.flag ? "wir-flag" : undefined}>
                          <td className="num">{wirBrk(c)}</td>
                          <td className="r">{c.amps ? c.amps + "A" : "—"}</td>
                          <td className="dim">{c.poles || c.brk.length}</td>
                          <td className="wir-serves">
                            <Serves s={s} c={c} />
                          </td>
                          <td>
                            <Feeds s={s} c={c} models={data.MODELS} />
                            {c.flag ? <div className="wir-q">Check: {c.flag}</div> : null}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} style={{ color: "var(--ink-3)" }}>
                          No breakers match.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}

/** The breakers of one room, at the end of the room's detail on the Floor Plan (nothing for salons without panel schedules). */
export function RoomBreakers({ s, r }: { s: Salon; r: Room }) {
  const E = s.electrical;
  if (!E) return null;
  const keys = [r.id || r.label || ""];
  if (isRestroom(r)) keys.push("Restrooms");
  const cs = E.circuits.filter((c) => c.rooms.some((x) => keys.includes(x)));
  return (
    <>
      <hr />
      <div className="model">Breakers</div>
      {!cs.length ? (
        <div className="note">No breaker on the panel schedules for this room.</div>
      ) : (
        <table className="wir-mini">
          <tbody>
            {cs.map((c, i) => (
              <tr key={i} className={c.flag ? "wir-flag" : undefined}>
                <td className="mono">
                  {c.panel}-{wirBrk(c)}
                </td>
                <td>{c.amps ? c.amps + "A" : ""}</td>
                <td>
                  {c.desc}
                  {c.rooms.length > 1 ? (
                    <>
                      {" "}
                      <span style={{ color: "var(--ink-3)" }}>(shared)</span>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
