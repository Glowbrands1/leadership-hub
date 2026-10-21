/** Sample salon floorplan from the design: lobby, tanning rooms, spa suites, office, restrooms and HVAC. */
export function SampleFloorplan({ locationName }: { locationName: string }) {
  return (
    <svg
      viewBox="0 0 520 300"
      role="img"
      aria-label={`Sample floorplan for ${locationName} with lobby, six tanning rooms, spa suites, restrooms and office`}
      className="h-auto w-full rounded-lg bg-cream"
    >
      <rect x="16" y="16" width="488" height="268" fill="#FFFFFF" stroke="#0A0A0A" strokeWidth="3" />
      <rect x="16" y="16" width="170" height="268" fill="#FBF3D5" stroke="#0A0A0A" strokeWidth="2" />
      <text x="101" y="140" textAnchor="middle" fontFamily="var(--font-sans)" fontSize="14" fontWeight="700" fill="#0A0A0A">
        Lobby + retail
      </text>
      <text x="101" y="160" textAnchor="middle" fontFamily="var(--font-sans)" fontSize="11" fill="#5A5648">
        Front desk
      </text>
      <g fill="#F0DC8A" stroke="#0A0A0A" strokeWidth="1.5">
        <rect x="196" y="26" width="50" height="76" />
        <rect x="252" y="26" width="50" height="76" />
        <rect x="308" y="26" width="50" height="76" />
        <rect x="364" y="26" width="50" height="76" />
        <rect x="420" y="26" width="76" height="76" />
      </g>
      <g fontFamily="var(--font-mono)" fontSize="12" fill="#0A0A0A" textAnchor="middle">
        <text x="221" y="68">1</text>
        <text x="277" y="68">2</text>
        <text x="333" y="68">3</text>
        <text x="389" y="68">4</text>
        <text x="458" y="68">5-6</text>
      </g>
      <text x="346" y="124" textAnchor="middle" fontFamily="var(--font-sans)" fontSize="11" fontWeight="600" fill="#5A5648">
        Tanning rooms
      </text>
      <rect x="196" y="140" width="190" height="134" fill="#EFE6C4" stroke="#0A0A0A" strokeWidth="2" />
      <text x="291" y="212" textAnchor="middle" fontFamily="var(--font-sans)" fontSize="14" fontWeight="700" fill="#0A0A0A">
        Spa suites
      </text>
      <rect x="386" y="140" width="110" height="64" fill="#F2F0E8" stroke="#0A0A0A" strokeWidth="2" />
      <text x="441" y="177" textAnchor="middle" fontFamily="var(--font-sans)" fontSize="12" fontWeight="600" fill="#0A0A0A">
        Office
      </text>
      <rect x="386" y="204" width="110" height="70" fill="#F2F0E8" stroke="#0A0A0A" strokeWidth="2" />
      <text x="441" y="243" textAnchor="middle" fontFamily="var(--font-sans)" fontSize="12" fontWeight="600" fill="#0A0A0A">
        Restrooms
      </text>
      <rect x="480" y="150" width="12" height="12" rx="2" fill="#C9A227" stroke="#0A0A0A" strokeWidth="1.5">
        <title>HVAC unit</title>
      </rect>
    </svg>
  );
}

export function FloorplanLegend() {
  const items = [
    { label: "Tanning room", color: "bg-warn" },
    { label: "Spa", color: "bg-spa" },
    { label: "HVAC unit", color: "bg-gold" },
  ];
  return (
    <div className="flex flex-wrap gap-4 text-[13px] text-muted">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className={`size-3 border border-ink ${i.color}`} aria-hidden />
          {i.label}
        </span>
      ))}
    </div>
  );
}
