"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AssistantPanel } from "./AssistantPanel";
import { Badge, Card, CardTitle, ChipSelect, KpiCard, cardClass, cx, tableHeadClass } from "@/components/ui";
import { MEETING_TIME } from "@/lib/clock";
import { kpis, locationCogsVsTarget, locationIdsForRegion, PERIOD_LABELS, summarize, type Period } from "@/lib/data/financials";
import { NEXT_L10_PREVIEW } from "@/lib/data/l10";
import { LOCATIONS } from "@/lib/data/locations";
import { formatCompactCurrency, formatPercent, parseIsoDate } from "@/lib/format";
import { useHvacUnits, useIssues, useTodos } from "@/lib/hub-state";
import { nextMeetingDate, worstHvacStatus } from "@/lib/status";
import { anyLocationTagged, locationCount, type MeetingSummary } from "@/lib/meetings/summary";
import { REGION_OPTIONS } from "@/lib/options";
import type { RegionFilter } from "@/lib/types";

const PERIOD_OPTIONS = (["week", "mtd", "qtd", "ytd"] as const).map((p) => ({ value: p, label: PERIOD_LABELS[p] }));

const COLS = "grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-3";

/**
 * `meetings` is the real L10 data (open items per meeting). When it is null or missing (not connected, signed out, error) the page keeps
 * its original behaviour and counts the hub's original sample issues and to-dos per location.
 */
export function HomeView({ meetings = null }: { meetings?: MeetingSummary[] | null }) {
  const [period, setPeriod] = useState<Period>("week");
  const [region, setRegion] = useState<RegionFilter>("ALL");
  const [hvac] = useHvacUnits();
  const [issues] = useIssues();
  const [todos] = useTodos();

  const locationIds = useMemo(() => locationIdsForRegion(region), [region]);
  const k = useMemo(() => kpis(summarize(period, locationIds)), [period, locationIds]);
  const locations = LOCATIONS.filter((l) => locationIds.includes(l.id));

  const meetingDay = parseIsoDate(nextMeetingDate()).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[26px] font-bold">Leadership overview</h1>
        <div className="flex flex-wrap gap-2">
          <ChipSelect label="Period" size="sm" value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
          <ChipSelect label="Region" size="sm" value={region} options={REGION_OPTIONS} onChange={setRegion} />
        </div>
      </header>

      <section aria-label="Key numbers" className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
        <KpiCard label="Revenue" value={formatCompactCurrency(k.revenue)} testId="kpi-revenue" />
        <KpiCard label="EBITDA" value={formatCompactCurrency(k.ebitda)} testId="kpi-ebitda" />
        <KpiCard label="COGS vs target" value={formatPercent(k.cogsVsTarget)} testId="kpi-cogs" />
        <KpiCard label="Labor %" value={formatPercent(k.laborPct)} testId="kpi-labor" />
      </section>

      <section aria-label="Locations" className={cx(cardClass, "overflow-x-auto")}>
        <div className="min-w-[640px]" role="table" aria-label="Locations">
          <div role="row" className={cx(COLS, tableHeadClass, "rounded-t-[9px] px-[18px] py-3")}>
            <span role="columnheader">LOCATION</span>
            <span role="columnheader">HVAC</span>
            <span role="columnheader">FLOORPLAN</span>
            <span role="columnheader">COGS</span>
            <span role="columnheader">L10 ITEMS</span>
          </div>
          {locations.map((loc) => {
            const openItems = meetings
              ? anyLocationTagged(meetings)
                ? locationCount(meetings, loc.id)
                : null
              : issues.filter((i) => i.locationId === loc.id).length + todos.filter((t) => t.locationId === loc.id && !t.done).length;
            return (
              <div role="row" key={loc.id} className={cx(COLS, "items-center border-t border-rule px-[18px] py-3.5 text-sm")}>
                <span role="cell" className="font-semibold">
                  {loc.name}
                </span>
                <span role="cell">
                  <Link href={`/salon?location=${loc.id}&tab=hvac`} title="View HVAC records">
                    <Badge>{worstHvacStatus(hvac[loc.id] ?? loc.hvac)}</Badge>
                  </Link>
                </span>
                <span role="cell">
                  <Link href={`/salon?location=${loc.id}`} className="font-semibold text-bronze hover:underline">
                    View
                  </Link>
                </span>
                <span role="cell" className="font-mono">
                  {formatPercent(locationCogsVsTarget(period, loc.id))}
                </span>
                <span role="cell" className="font-mono">
                  {openItems === null ? (
                    <span title="Meeting items are not tied to a location yet" className="text-muted">
                      —
                    </span>
                  ) : (
                    <Link href="/l10" className="hover:text-bronze hover:underline">
                      {openItems}
                    </Link>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {meetings && (
        <Card aria-label="Open L10 items" className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between">
            <CardTitle>Open L10 items</CardTitle>
            <Link href="/meetings" className="text-[13px] font-semibold text-bronze hover:underline">
              All meetings
            </Link>
          </div>
          {meetings.map((m) => (
            <div key={m.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-rule py-2 text-sm">
              <Link href={`/meetings/${m.key}`} className="font-semibold hover:text-bronze hover:underline">
                {m.name}
              </Link>
              <span className="font-mono text-muted">
                {m.openIssues} issues · {m.openTodos} to-dos · {m.offTrackRocks} rocks off track
              </span>
            </div>
          ))}
        </Card>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-3">
        <Card aria-label="Next L10" className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between">
            <CardTitle>
              Next L10 · {meetingDay}, {MEETING_TIME} CT
            </CardTitle>
            <Link href="/l10" className="text-[13px] font-semibold text-bronze hover:underline">
              Open
            </Link>
          </div>
          {NEXT_L10_PREVIEW.map((item) => (
            <div key={item.label} className="flex justify-between border-t border-rule py-2 text-sm">
              <span>{item.label}</span>
              <span className="font-mono text-muted">{item.minutes}m</span>
            </div>
          ))}
        </Card>
        <AssistantPanel />
      </div>
    </>
  );
}
