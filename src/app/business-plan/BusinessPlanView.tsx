"use client";

import { useState, type ReactNode } from "react";
import { Button, Card, CardTitle, Eyebrow, StatusToggle, cx, inputClass } from "@/components/ui";
import type { BusinessPlan } from "@/lib/data/plan";
import { formatLongDate } from "@/lib/format";
import { useBusinessPlan, useRocks } from "@/lib/hub-state";
import type { RockStatus } from "@/lib/types";

const ROCK_STATUSES: readonly RockStatus[] = ["On track", "At risk", "Off track", "Done"];

const planCard = "flex flex-col gap-2";
const lineItem = "border-t border-line/50 py-2.5 text-sm";

export function BusinessPlanView() {
  const [plan, setPlan] = useBusinessPlan();
  const [rocks, setRocks] = useRocks();
  const [draft, setDraft] = useState<BusinessPlan | null>(null);
  const editing = draft !== null;
  const p = draft ?? plan;

  function update<K extends keyof BusinessPlan>(key: K, value: BusinessPlan[K]) {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
  }

  function updateAt<K extends "coreValues" | "uniques" | "oneYearGoals">(key: K, index: number, value: string) {
    setDraft((d) => {
      if (!d) return d;
      const next = [...d[key]] as BusinessPlan[K];
      next[index] = value;
      return { ...d, [key]: next };
    });
  }

  /** Text when viewing, an input when editing. */
  function text(key: string, value: string, onChange: (v: string) => void, opts: { multiline?: boolean; className?: string } = {}): ReactNode {
    if (!editing) return value;
    const shared = cx(inputClass, "font-normal text-ink", opts.className);
    return opts.multiline ? (
      <textarea aria-label={key} className={cx(shared, "min-h-16 py-2")} value={value} onChange={(e) => onChange(e.target.value)} />
    ) : (
      <input aria-label={key} className={shared} value={value} onChange={(e) => onChange(e.target.value)} />
    );
  }

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Eyebrow>BUSINESS PLAN</Eyebrow>
          <h1 className="m-0 mt-1 text-[22px] leading-tight sm:text-[28px] font-bold tracking-tight">{p.year} Business Plan</h1>
        </div>
        {editing ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                setPlan(draft);
                setDraft(null);
              }}
            >
              Save plan
            </Button>
          </div>
        ) : (
          <Button onClick={() => setDraft(plan)}>Edit plan</Button>
        )}
      </header>

      {editing && (
        <p role="status" className="glass-tile m-0 bg-sunny/70 px-4 py-2.5 text-sm">
          Editing the {p.year} plan. Changes are saved for this preview when you select Save plan.
        </p>
      )}

      <section aria-label="Vision" className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4">
        <Card className={planCard}>
          <CardTitle className="mb-1">Core values</CardTitle>
          {p.coreValues.map((v, i) => (
            <div key={i} className={lineItem}>
              {text(`Core value ${i + 1}`, v, (val) => updateAt("coreValues", i, val))}
            </div>
          ))}
        </Card>
        <Card className={planCard}>
          <CardTitle className="mb-1">Core focus</CardTitle>
          <Eyebrow>PURPOSE</Eyebrow>
          <div className="text-[15px]">{text("Purpose", p.purpose, (v) => update("purpose", v), { multiline: true })}</div>
          <Eyebrow className="mt-2">NICHE</Eyebrow>
          <div className="text-[15px]">{text("Niche", p.niche, (v) => update("niche", v), { multiline: true })}</div>
        </Card>
        <Card className={planCard}>
          <CardTitle className="mb-1">10-year target</CardTitle>
          <div className="font-mono text-[28px] font-medium tracking-tight tabular-nums">
            {text("10-year target", p.tenYearTarget, (v) => update("tenYearTarget", v), { className: "font-mono text-lg" })}
          </div>
          <div className="text-sm text-muted">Set by leadership team on {formatLongDate(p.targetSetOn)}.</div>
        </Card>
      </section>

      <Card aria-label="Marketing strategy" className="flex flex-col gap-3.5">
        <CardTitle className="mb-1">Marketing strategy</CardTitle>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-3.5">
          <MarketingTile label="TARGET MARKET">
            {text("Target market", p.targetMarket, (v) => update("targetMarket", v), { multiline: true })}
          </MarketingTile>
          <MarketingTile label="THREE UNIQUES">
            {editing ? (
              <div className="flex flex-col gap-2">
                {p.uniques.map((u, i) => (
                  <span key={i}>{text(`Unique ${i + 1}`, u, (v) => updateAt("uniques", i, v))}</span>
                ))}
              </div>
            ) : (
              p.uniques.join(", ")
            )}
          </MarketingTile>
          <MarketingTile label="PROVEN PROCESS">
            {text("Proven process", p.provenProcess, (v) => update("provenProcess", v), { multiline: true })}
          </MarketingTile>
          <MarketingTile label="GUARANTEE">{text("Guarantee", p.guarantee, (v) => update("guarantee", v), { multiline: true })}</MarketingTile>
        </div>
      </Card>

      <section className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-4">
        <Card className={planCard}>
          <CardTitle className="mb-1">3-year picture</CardTitle>
          <LabeledLine label="Revenue:">{text("3-year revenue", p.threeYearRevenue, (v) => update("threeYearRevenue", v))}</LabeledLine>
          <LabeledLine label="Locations:">
            {text("3-year locations", p.threeYearLocations, (v) => update("threeYearLocations", v))}
          </LabeledLine>
          <LabeledLine label="What does it look like?">
            {text("3-year picture", p.threeYearPicture, (v) => update("threeYearPicture", v), { multiline: true })}
          </LabeledLine>
        </Card>
        <Card className={planCard}>
          <CardTitle className="mb-1">1-year plan</CardTitle>
          <LabeledLine label="Revenue goal:">{text("1-year revenue goal", p.oneYearRevenue, (v) => update("oneYearRevenue", v))}</LabeledLine>
          {p.oneYearGoals.map((g, i) => (
            <LabeledLine key={i} label={`Goal ${i + 1}:`}>
              {text(`Goal ${i + 1}`, g, (v) => updateAt("oneYearGoals", i, v))}
            </LabeledLine>
          ))}
        </Card>
        <Card aria-label="Quarterly rocks" className={planCard}>
          <CardTitle className="mb-1">Quarterly rocks</CardTitle>
          {rocks.map((rock) => (
            <div key={rock.id} className={cx(lineItem, "flex items-center justify-between gap-3")}>
              <span>
                {rock.title} · {rock.owner}
              </span>
              <StatusToggle
                label={rock.title}
                value={rock.status}
                options={ROCK_STATUSES}
                onChange={(status) => setRocks((prev) => prev.map((r) => (r.id === rock.id ? { ...r, status } : r)))}
              />
            </div>
          ))}
        </Card>
      </section>
    </>
  );
}

function MarketingTile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="glass-tile p-4">
      <Eyebrow>{label}</Eyebrow>
      <div className="mt-1.5 text-sm">{children}</div>
    </div>
  );
}

function LabeledLine({ label, children }: { label: string; children: ReactNode }) {
  if (typeof children === "string") {
    return (
      <div className={lineItem}>
        {label} {children}
      </div>
    );
  }
  return (
    <div className={cx(lineItem, "flex flex-wrap items-baseline gap-x-1 gap-y-1.5 [&>input]:flex-1 [&>textarea]:basis-full")}>
      <span>{label}</span> {children}
    </div>
  );
}
