/** Sample salon floorplan: lobby, tanning rooms, spa suites, office, restrooms and HVAC. Tinted with brand tokens. */
const TAN = ["Tan 1", "Tan 2", "Tan 3", "Tan 4", "Tan 5", "Tan 6"];

export function SampleFloorplan({ locationName }: { locationName: string }) {
  return (
    <svg
      viewBox="0 0 520 300"
      role="img"
      aria-label={`Sample floorplan for ${locationName} with lobby, six tanning rooms, spa suites, restrooms and office`}
      className="glass-tile h-auto w-full"
    >
      <g fontFamily="var(--font-sans)" textAnchor="middle" dominantBaseline="middle">
        <rect x="12" y="12" width="168" height="276" rx="12" fill="var(--color-sunny)" stroke="var(--color-line)" />
        <text x="96" y="142" fontSize="13" fontWeight="700" fill="var(--color-ink)">
          Lobby + retail
        </text>
        <text x="96" y="162" fontSize="11" fill="var(--color-muted)">
          Front desk
        </text>

        {TAN.map((label, i) => {
          const x = 190 + (i % 3) * 72;
          const y = 12 + Math.floor(i / 3) * 70;
          return (
            <g key={label}>
              <rect x={x} y={y} width="64" height="62" rx="10" fill="var(--color-bar)" stroke="var(--color-line)" />
              <text x={x + 32} y={y + 31} fontSize="11" fontWeight="600" fill="var(--color-ink)">
                {label}
              </text>
            </g>
          );
        })}

        {["Spa A", "Spa B"].map((label, i) => (
          <g key={label}>
            <rect x="406" y={12 + i * 70} width="102" height="62" rx="10" fill="var(--color-ink)" fillOpacity="0.8" />
            <text x="457" y={43 + i * 70} fontSize="11" fontWeight="700" fill="var(--color-gold-head)">
              {label}
            </text>
          </g>
        ))}

        <rect x="190" y="152" width="208" height="136" rx="12" fill="#ffffff" fillOpacity="0.85" stroke="var(--color-line)" />
        <text x="294" y="220" fontSize="12" fontWeight="600" fill="var(--color-ink)">
          Office
        </text>
        <rect x="406" y="152" width="102" height="64" rx="10" fill="#ffffff" fillOpacity="0.85" stroke="var(--color-line)" />
        <text x="457" y="184" fontSize="11" fontWeight="600" fill="var(--color-ink)">
          Restrooms
        </text>
        <rect x="406" y="224" width="102" height="64" rx="10" fill="#ffffff" fillOpacity="0.85" stroke="var(--color-line)" />
        <rect x="420" y="249" width="14" height="14" rx="3" fill="var(--color-gold)" stroke="var(--color-bronze)">
          <title>HVAC unit</title>
        </rect>
        <text x="468" y="256" fontSize="11" fontWeight="600" fill="var(--color-ink)">
          HVAC
        </text>
      </g>
    </svg>
  );
}

export function FloorplanLegend() {
  const items = [
    { label: "Lobby", color: "bg-sunny" },
    { label: "Tanning room", color: "bg-bar" },
    { label: "Spa", color: "bg-ink/80" },
    { label: "HVAC unit", color: "bg-gold" },
  ];
  return (
    <ul aria-label="Legend" className="m-0 flex list-none flex-wrap gap-2 p-0 text-xs font-medium">
      {items.map((i) => (
        <li key={i.label} className="glass-tile inline-flex items-center gap-1.5 rounded-full px-2.5 py-1">
          <span className={`size-2.5 rounded-full ring-1 ring-ink/15 ${i.color}`} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
