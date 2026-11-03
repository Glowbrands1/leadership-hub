import type { KeyPerson } from "@/lib/tracker/v2";

/*
 * The Quarterly Tracker app's reference charts, redrawn in the Hub's palette: the team assessment scatter (core values
 * against role accountability), the "evaluating potential" nine-box (performance / fit against potential) and the
 * brand flywheel donut. Scores are 1–10 (decimals allowed); a person missing a value is left off that chart.
 */

const INK = "#0a0a0a";
const GOLD_HEAD = "#d9b93e";
const LINE = "#cfc8b2";
const MUTED = "#5a5648";
const ACCENT = "#755a0c";
const DONE = "#1b5e2a";

/** Initials from the first letters of the first two words, upper case. */
export const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();

/** People at the same point are spread 22px apart horizontally, centred on it. */
function spread<T extends { key: string }>(points: (T & { x: number; y: number })[]): (T & { x: number; y: number })[] {
  const groups = new Map<string, (T & { x: number; y: number })[]>();
  for (const p of points) groups.set(`${p.x}|${p.y}`, [...(groups.get(`${p.x}|${p.y}`) ?? []), p]);
  return [...groups.values()].flatMap((g) => g.map((p, i) => ({ ...p, x: p.x + (i - (g.length - 1) / 2) * 22 })));
}

const has = (v: number | null): v is number => v !== null && Number.isFinite(v);

/** Team assessment: core values (x) against role accountability (y), both 1–10. */
export function TeamAssessmentChart({ people }: { people: KeyPerson[] }) {
  const W = 420;
  const H = 380;
  const m = { l: 40, b: 40, t: 22, r: 30 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const X = (v: number) => m.l + (pw * (v - 1)) / 9;
  const Y = (v: number) => m.t + ph - (ph * (v - 1)) / 9;
  const ticks = Array.from({ length: 10 }, (_, i) => i + 1);
  const pts = spread(people.filter((p) => has(p.cv) && has(p.ra)).map((p) => ({ key: p.id, p, x: X(p.cv!), y: Y(p.ra!) })));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Team assessment: core values rating against role accountability" className="h-auto w-full" data-testid="team-assessment-chart">
      <rect x={X(7)} y={Y(10)} width={X(10) - X(7)} height={Y(7.5) - Y(10)} fill="#cfe7d3" opacity={0.55} />
      <text x={X(7) + 6} y={Y(10) + 14} fontSize="11" fontWeight="700" fill={DONE}>
        A · right people, right seats
      </text>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={X(t)} x2={X(t)} y1={m.t} y2={m.t + ph} stroke={LINE} strokeOpacity={0.5} />
          <line x1={m.l} x2={m.l + pw} y1={Y(t)} y2={Y(t)} stroke={LINE} strokeOpacity={0.5} />
          <text x={X(t)} y={m.t + ph + 14} fontSize="10" textAnchor="middle" fill={MUTED}>
            {t}
          </text>
          <text x={m.l - 8} y={Y(t) + 3} fontSize="10" textAnchor="end" fill={MUTED}>
            {t}
          </text>
        </g>
      ))}
      <line x1={m.l} x2={m.l + pw} y1={Y(5.5)} y2={Y(5.5)} stroke={ACCENT} strokeWidth={1.5} strokeDasharray="6 4" />
      <text x={m.l + pw - 4} y={Y(5.5) - 5} fontSize="10" fontWeight="700" textAnchor="end" fill={ACCENT}>
        Law of the lid
      </text>
      <text x={m.l + pw / 2} y={H - 6} fontSize="11" textAnchor="middle" fill={MUTED} fontWeight="600">
        Core values rating →
      </text>
      <text x={12} y={m.t + ph / 2} fontSize="11" textAnchor="middle" fill={MUTED} fontWeight="600" transform={`rotate(-90 12 ${m.t + ph / 2})`}>
        Role accountability →
      </text>
      {pts.map(({ key, p, x, y }) => (
        <g key={key} data-testid="assessment-dot">
          <title>{`${p.name} - core values ${p.cv} / role accountability ${p.ra}`}</title>
          <circle cx={x} cy={y} r={11} fill={INK} />
          <text x={x} y={y + 3.5} fontSize="9" fontWeight="700" textAnchor="middle" fill={GOLD_HEAD}>
            {initialsOf(p.name)}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** Low / middle / high bands: high-high green, the middle amber, low-low pink (the intuitive reading). */
const NINE_BOX_FILL = ["#f3d4d4", "#f6e7a8", "#cfe7d3"];

/** Evaluating potential: overall performance / fit (x) against potential (y), both 1–10, in a 3×3 grid. */
export function NineBoxChart({ people }: { people: KeyPerson[] }) {
  const W = 420;
  const H = 380;
  // A little more room on the left than the app (40) so "Medium" and the rotated "Potential" title do not touch.
  const m = { l: 56, b: 40, t: 14, r: 14 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const X = (v: number) => m.l + (pw * (v - 1)) / 9;
  const Y = (v: number) => m.t + ph - (ph * (v - 1)) / 9;
  const bands = [1, 4, 7];
  const pts = spread(people.filter((p) => has(p.perf) && has(p.pot)).map((p) => ({ key: p.id, p, x: X(p.perf!), y: Y(p.pot!) })));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Evaluating potential: potential against overall performance and fit" className="h-auto w-full" data-testid="nine-box-chart">
      {bands.map((x0, i) =>
        bands.map((y0, j) => (
          <rect key={`${i}-${j}`} x={X(x0) + 1} y={Y(y0 + 3) + 1} width={X(x0 + 3) - X(x0) - 2} height={Y(y0) - Y(y0 + 3) - 2} fill={NINE_BOX_FILL[Math.min(2, Math.round((i + j) / 2))]} data-testid="nine-box-cell" />
        )),
      )}
      {[
        { v: 2.5, t: "Low" },
        { v: 5.5, t: "Medium" },
        { v: 8.5, t: "High" },
      ].map(({ v, t }) => (
        <g key={t}>
          <text x={X(v)} y={m.t + ph + 14} fontSize="10" textAnchor="middle" fill={MUTED}>
            {t}
          </text>
          <text x={m.l - 6} y={Y(v) + 3} fontSize="10" textAnchor="end" fill={MUTED}>
            {t}
          </text>
        </g>
      ))}
      {[
        { v: 8.6, t: "Leadership team" },
        { v: 5.6, t: "Mid-level mgmt" },
        { v: 2.6, t: "Individual contributor" },
      ].map(({ v, t }) => (
        <text key={t} x={X(1) + 6} y={Y(v)} fontSize="10" fontWeight="700" fill={MUTED} opacity={0.8}>
          {t}
        </text>
      ))}
      <text x={m.l + pw / 2} y={H - 6} fontSize="11" textAnchor="middle" fill={MUTED} fontWeight="600">
        Overall performance / fit →
      </text>
      <text x={12} y={m.t + ph / 2} fontSize="11" textAnchor="middle" fill={MUTED} fontWeight="600" transform={`rotate(-90 12 ${m.t + ph / 2})`}>
        Potential →
      </text>
      {pts.map(({ key, p, x, y }) => (
        <g key={key} data-testid="potential-dot">
          <title>{`${p.name} - performance ${p.perf} / potential ${p.pot}`}</title>
          <circle cx={x} cy={y} r={11} fill={ACCENT} />
          <text x={x} y={y + 3.5} fontSize="9" fontWeight="700" textAnchor="middle" fill="#ffffff">
            {initialsOf(p.name)}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** One palette per brand (Hub golds, then Hub inks), repeated when a wheel has more stages. */
export const FLYWHEEL_PALETTES = [
  ["#755a0c", "#8a6a0f", "#a8841a", "#c9a227", "#d9b93e", "#5a4609"],
  ["#0a0a0a", "#2e2b22", "#4a463a", "#5a5648", "#77735f", "#1c1a14"],
];

/** Text colour that reads on a segment colour. */
const onColor = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? INK : "#ffffff";
};
export const segmentColors = (n: number, brandIndex: number) => Array.from({ length: Math.max(1, n) }, (_, i) => FLYWHEEL_PALETTES[brandIndex % FLYWHEEL_PALETTES.length][i % 6]);
export const segmentText = onColor;

/** The flywheel: a ring of N equal numbered segments with the brand in the middle. */
export function FlywheelDonut({ stages, brand, brandIndex }: { stages: number; brand: string; brandIndex: number }) {
  const n = Math.max(1, stages);
  const c = 110;
  const R = 100;
  const r = 58;
  const gap = n > 1 ? 0.035 : 0;
  const colors = segmentColors(n, brandIndex);
  const pt = (rad: number, a: number) => [c + rad * Math.sin(a), c - rad * Math.cos(a)];
  const seg = (i: number) => {
    const a0 = (2 * Math.PI * i) / n + gap;
    const a1 = (2 * Math.PI * (i + 1)) / n - gap;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const [x0, y0] = pt(R, a0);
    const [x1, y1] = pt(R, a1);
    const [x2, y2] = pt(r, a1);
    const [x3, y3] = pt(r, a0);
    return `M ${x0} ${y0} A ${R} ${R} 0 ${large} 1 ${x1} ${y1} L ${x2} ${y2} A ${r} ${r} 0 ${large} 0 ${x3} ${y3} Z`;
  };
  return (
    <svg viewBox="0 0 220 220" role="img" aria-label={`${brand} flywheel, ${n} stages`} className="h-auto w-full max-w-[220px]" data-testid="flywheel-donut">
      {n === 1 ? (
        <circle cx={c} cy={c} r={(R + r) / 2} fill="none" stroke={colors[0]} strokeWidth={R - r} />
      ) : (
        Array.from({ length: n }, (_, i) => <path key={i} d={seg(i)} fill={colors[i]} />)
      )}
      {Array.from({ length: n }, (_, i) => {
        const [x, y] = pt((R + r) / 2, (2 * Math.PI * (i + 0.5)) / n);
        return (
          <text key={i} x={x} y={y + 5} fontSize="15" fontWeight="800" textAnchor="middle" fill={onColor(colors[i])}>
            {i + 1}
          </text>
        );
      })}
      <text x={c} y={c + 4} fontSize="11" fontWeight="800" textAnchor="middle" fill={MUTED} style={{ fontVariant: "small-caps", letterSpacing: "0.04em" }}>
        {brand}
      </text>
    </svg>
  );
}
