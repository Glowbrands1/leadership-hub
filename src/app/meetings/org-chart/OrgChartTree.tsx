"use client";

import { useState } from "react";
import { Button, Card, cx } from "@/components/ui";
import { branchIds, countSeats, initials, isOpenSeat, type OrgNode } from "@/lib/meetings/orgTree";

function Node({ node, depth, expanded, toggle }: { node: OrgNode; depth: number; expanded: Set<string>; toggle: (id: string) => void }) {
  const hasChildren = node.children.length > 0;
  const hasDetail = hasChildren || node.responsibilities.length > 0;
  const open = expanded.has(node.id);
  const openSeat = isOpenSeat(node);
  const label = openSeat ? `Open seat · ${node.title}` : `${node.name}, ${node.title}`;
  return (
    <li>
      <div className="flex items-start gap-2 rounded-lg py-1 pr-2 hover:bg-cream" style={{ paddingLeft: depth * 4 }}>
        <button
          type="button"
          disabled={!hasDetail}
          aria-expanded={hasDetail ? open : undefined}
          aria-label={`${open ? "Collapse" : "Expand"} ${label}`}
          onClick={() => toggle(node.id)}
          className={cx("flex size-11 flex-none items-center justify-center rounded text-muted", hasDetail ? "hover:text-ink" : "opacity-0")}
        >
          {hasDetail && <span aria-hidden>{open ? "▾" : "▸"}</span>}
        </button>
        <span
          aria-hidden
          className={cx(
            "mt-1.5 flex size-8 flex-none items-center justify-center rounded-full text-[11px] font-bold",
            openSeat ? "border border-dashed border-field text-muted" : depth === 0 ? "bg-ink text-gold-head" : "bg-cream text-bronze-deep",
          )}
        >
          {initials(node.name)}
        </span>
        <div className="min-w-0 flex-1 py-2">
          <div className="flex flex-wrap items-baseline gap-x-2" data-open-seat={openSeat || undefined}>
            <span className={cx("text-sm font-bold", openSeat && "font-semibold text-muted italic")}>{openSeat ? "Open seat" : node.name}</span>
            <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">{node.title}</span>
          </div>
          {open && node.responsibilities.length > 0 && (
            <ul aria-label={`Responsibilities of ${node.title}`} className="m-0 mt-1 grid list-none grid-cols-1 gap-x-4 p-0 text-xs text-muted sm:grid-cols-2">
              {node.responsibilities.map((r, i) => (
                <li key={i} className="before:mr-1.5 before:text-bronze-deep before:content-['•']">
                  {r}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {hasChildren && open && (
        <ul className="m-0 ml-[22px] list-none border-l border-line p-0 pl-1">
          {node.children.map((c) => (
            <Node key={c.id} node={c} depth={depth + 1} expanded={expanded} toggle={toggle} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function OrgChartTree({ root }: { root: OrgNode }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([root.id]));
  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const { seats, open } = countSeats(root);
  return (
    <Card aria-label="Company org chart" className="flex flex-col gap-3 px-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-sm text-muted" data-testid="seat-count">
          {seats} seats · {open} open
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setExpanded(new Set(branchIds(root)))}>
            Expand all
          </Button>
          <Button variant="outline" onClick={() => setExpanded(new Set([root.id]))}>
            Collapse all
          </Button>
        </div>
      </div>
      <ul className="m-0 list-none p-0">
        <Node node={root} depth={0} expanded={expanded} toggle={toggle} />
      </ul>
      <p className="m-0 text-center text-xs text-muted">Use the arrows to open each branch. Open a person to see their responsibilities.</p>
    </Card>
  );
}
