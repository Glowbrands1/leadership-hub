"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Eyebrow, PillTabs, cx } from "@/components/ui";
import type { TrackerSave } from "@/lib/tracker/data.server";
import type { LoadedTracker } from "@/lib/tracker/tracker";
import type { Vto } from "@/lib/meetings/types";
import type { CoreImport } from "./actions";
import { mergeThreeWay } from "@/lib/meetings/merge";
import { defaultQuarter, defaultYear, readTrackerV2, type TrackerV2 } from "@/lib/tracker/v2";
import { ImportDialog } from "./ImportDialog";
import { useRemembered, type EditFn } from "./parts";
import { AnnualGoals } from "./tabs/AnnualGoals";
import { Issues } from "./tabs/Issues";
import { Reference } from "./tabs/Reference";
import { ThreeYear } from "./tabs/ThreeYear";
import { Overview } from "./tabs/Overview";
import { Rocks } from "./tabs/Rocks";
import { TeamHealth } from "./tabs/TeamHealth";

export type SaveTrackerFn = (expectedVersion: number, doc: Record<string, unknown>) => Promise<TrackerSave>;

type Tab = "overview" | "rocks" | "goals" | "plan" | "issues" | "reference" | "health";
const TABS = [
  { id: "overview", label: "Overview" },
  { id: "rocks", label: "Rocks" },
  { id: "goals", label: "Annual goals" },
  { id: "plan", label: "3-year plan" },
  { id: "issues", label: "Long-term issues" },
  { id: "reference", label: "Reference" },
  { id: "health", label: "Team health" },
] as const;

/**
 * The company's Quarterly Tracker: the quarter at a glance, rocks by quarter, the year's measurables and goals, and
 * Team Health. Everyone who can open it reads it; hub admins get Edit (one versioned save for all their changes) and
 * Import (an export of the Quarterly Tracker app replaces the content in one save; History keeps the old version).
 */
export function TrackerView({
  initial,
  canEdit,
  save,
  today,
  readOnly,
  plan = null,
  importCore,
}: {
  initial: LoadedTracker;
  /** The Leadership meeting's Business Plan (vision, mission, niche, values, brands), or null when not readable. */
  plan?: Vto | null;
  /** The optional Business Plan step of an import. */
  importCore?: (core: unknown) => Promise<CoreImport>;
  canEdit: boolean;
  save?: SaveTrackerFn;
  /** YYYY-MM-DD, the business day. */
  today: string;
  /** An old version: no editing; the page adds its own banner and restore button. */
  readOnly?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [version, setVersion] = useState(initial.version);
  const [doc, setDoc] = useState<TrackerV2>(() => readTrackerV2(initial.doc));
  const [draft, setDraft] = useState<TrackerV2 | null>(null);
  const [status, setStatus] = useState<{ kind: "idle" | "saving" | "saved" | "imported" } | { kind: "merged"; clashes: string[] } | { kind: "error"; message: string } | { kind: "stale"; latest: LoadedTracker }>({ kind: "idle" });

  const editing = draft !== null;
  const shown = draft ?? doc;
  const [quarter, setQuarter] = useRemembered("hub.tracker.quarter", defaultQuarter(doc, today), (v) => /^\d{4}-Q[1-4]$/.test(v));
  const [yearText, setYearText] = useRemembered("hub.tracker.year", String(defaultYear(doc, today)), (v) => /^\d{4}$/.test(v));
  const year = Number(yearText);
  const edit: EditFn | undefined = editing ? (f) => setDraft((d) => (d ? f(d) : d)) : undefined;

  /*
   * Two or more people can edit the tracker at once (the owner, 24 Nov 2026: "2 or more people should be able to save
   * and use the apps and tabs and meeting simultaneously"). When someone else saved first, their changes and mine are
   * merged item by item (as in the meetings) and saved on top straight away; where we changed the very same value, mine
   * (the later save) is kept and the page says so. Only if the record keeps moving under us does it fall back to asking.
   */
  async function onSave(on = version) {
    if (!draft || !save) return;
    setStatus({ kind: "saving" });
    let base: TrackerV2 = doc;
    let mine: TrackerV2 = draft;
    let at = on;
    const clashes: string[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await save(at, mine as unknown as Record<string, unknown>);
      if (res.ok) {
        setVersion(res.version);
        // What the server keeps: items left without text are dropped.
        setDoc(readTrackerV2(mine));
        setDraft(null);
        setStatus(clashes.length ? { kind: "merged", clashes: [...new Set(clashes)].slice(0, 3) } : { kind: "saved" });
        return;
      }
      if (res.kind !== "stale") {
        setStatus({ kind: "error", message: res.message });
        return;
      }
      const theirs = readTrackerV2(res.latest.doc);
      const merged = mergeThreeWay(base, mine, theirs, "", "local");
      clashes.push(...merged.conflicts);
      mine = readTrackerV2(merged.merged);
      base = theirs;
      at = res.latest.version;
      if (attempt === 4) setStatus({ kind: "stale", latest: res.latest });
    }
  }

  function loadTheirs(latest: LoadedTracker) {
    setVersion(latest.version);
    setDoc(readTrackerV2(latest.doc));
    setDraft(null);
    setStatus({ kind: "idle" });
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>TRACKER</Eyebrow>
          <h1 className="m-0 mt-0.5 text-[26px] font-bold">Quarterly Tracker</h1>
          <p className="m-0 mt-1 max-w-[70ch] text-sm text-muted">The quarter at a glance, rocks by quarter, the year&apos;s measurables and goals, the 3-year plan, long-term issues, the business plan for reference, and Team Health. Figures show as they were typed; % of goal and pace are worked out from them.</p>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/meetings/tracker/history" className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-bronze-deep hover:underline">
              History
            </Link>
            {canEdit && !editing && save && <ImportDialog importCore={importCore} version={version} save={save} onImported={(d, v) => (setDoc(d), setVersion(v), setStatus({ kind: "imported" }))} onStale={loadTheirs} />}
            {canEdit && !editing && (
              <Button variant="primary" onClick={() => (setDraft(structuredClone(doc)), setStatus({ kind: "idle" }))}>
                Edit
              </Button>
            )}
            {editing && (
              <>
                <Button onClick={() => (setDraft(null), setStatus({ kind: "idle" }))}>Cancel</Button>
                <Button variant="primary" onClick={() => onSave()} disabled={status.kind === "saving"}>
                  {status.kind === "saving" ? "Saving…" : "Save"}
                </Button>
              </>
            )}
          </div>
        )}
      </header>

      <p role="status" aria-live="polite" data-testid="tracker-status" data-status={status.kind} className={cx("m-0 text-sm", status.kind === "error" || status.kind === "stale" ? "font-semibold text-warn-ink" : "text-muted", status.kind === "idle" && "sr-only")}>
        {status.kind === "saved"
          ? "Saved."
          : status.kind === "merged"
            ? `Saved. Someone else was editing too: both sets of changes are saved; where you changed the same thing, yours was kept (${status.clashes.join("; ")}).`
            : status.kind === "imported" ? "Imported. The previous version is in History." : status.kind === "saving" ? "Saving…" : status.kind === "error" ? `Not saved: ${status.message}` : status.kind === "stale" ? "Not saved: someone else saved a newer version while you were editing." : ""}
      </p>
      {status.kind === "stale" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-[10px] border border-warn bg-warn/30 p-4 text-sm">
          <span className="min-w-0 flex-1">Your edits are still here. Load their version (your edits are dropped), or save yours on top of it (theirs stays in History).</span>
          <Button onClick={() => loadTheirs(status.latest)}>Load their version</Button>
          <Button variant="primary" onClick={() => onSave(status.latest.version)}>
            Save mine on top
          </Button>
        </div>
      )}
      {editing && <p className="m-0 rounded-lg bg-sunny px-4 py-2 text-sm">Editing: changes on every tab are kept until you press Save (one new version).</p>}

      <PillTabs tabs={TABS} value={tab} onChange={setTab} label="Tracker views" idPrefix="tracker" />

      <div id={`tracker-panel-${tab}`} role="tabpanel" aria-labelledby={`tracker-tab-${tab}`} className="flex flex-col gap-4">
        {tab === "overview" && <Overview doc={shown} today={today} quarter={quarter} setQuarter={setQuarter} />}
        {tab === "rocks" && <Rocks doc={shown} edit={edit} today={today} quarter={quarter} setQuarter={setQuarter} />}
        {tab === "goals" && <AnnualGoals doc={shown} edit={edit} today={today} year={year} setYear={(y) => setYearText(String(y))} />}
        {tab === "plan" && <ThreeYear doc={shown} edit={edit} today={today} />}
        {tab === "issues" && <Issues doc={shown} edit={edit} today={today} />}
        {tab === "reference" && <Reference doc={shown} edit={edit} vto={plan} canEditPlan={canEdit && !readOnly} goTo={setTab} />}
        {tab === "health" && <TeamHealth doc={shown} edit={edit} today={today} />}
      </div>
    </div>
  );
}
