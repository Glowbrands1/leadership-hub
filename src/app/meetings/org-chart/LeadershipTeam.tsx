import Link from "next/link";
import type { SeatNode } from "@/lib/meetings/report";
import "./leadership-team.css";

/** Joins class names (ui.tsx's cx is a client function, which a server component cannot call). */
const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

function SeatBox({ seat }: { seat: SeatNode }) {
  return (
    <div className={cx("lt-box flex h-full flex-col gap-2 rounded-2xl px-3 py-2.5", seat.open ? "border-2 border-dashed border-line bg-transparent" : "bg-white/80 ring-1 ring-line/60 shadow-card")} data-testid="leadership-seat">
      <div className="flex items-center gap-2">
        <span aria-hidden className={cx("inline-flex size-9 flex-none items-center justify-center rounded-full text-xs font-bold", seat.open ? "bg-cream text-muted" : "bg-ink text-gold-head")}>
          {seat.open ? "?" : seat.initials}
        </span>
        <span className="min-w-0">
          <span className="block text-sm leading-tight font-bold">{seat.title || "Seat"}</span>
          <span className={cx("block text-xs", seat.open ? "font-semibold text-muted" : "text-ink")}>{seat.open ? "Open" : seat.name}</span>
        </span>
      </div>
      {seat.responsibilities.length > 0 && (
        <ul className="m-0 list-disc pl-5 text-xs leading-snug">
          {seat.responsibilities.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Branch({ seat }: { seat: SeatNode }) {
  return (
    <>
      <SeatBox seat={seat} />
      {seat.children.length > 0 && (
        <ul className="lt-children" aria-label={`Reports to ${seat.title || "this seat"}`}>
          {seat.children.map((c) => (
            <li key={c.id}>
              <Branch seat={c} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * The Leadership Team box diagram, read from the Leadership L10's Accountability Chart (the one source of truth: an
 * edit there shows here). Read-only on this page; people who can open the Leadership L10 get a link to edit it.
 */
export function LeadershipTeam({ roots, canEdit }: { roots: SeatNode[]; canEdit: boolean }) {
  return (
    <section aria-labelledby="leadership-team-title" className="lt-section glass flex flex-col gap-4 p-5" data-testid="leadership-team">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="leadership-team-title" className="m-0 text-lg font-bold">
            Leadership Team
          </h2>
          <p className="m-0 text-xs text-muted">From the Leadership L10&apos;s Accountability Chart.</p>
        </div>
        {canEdit && (
          <Link href="/meetings/leadership?view=accountability" className="inline-flex min-h-11 items-center px-2 text-[13px] font-semibold text-bronze-deep hover:underline print:hidden">
            Edit in the Leadership Accountability Chart
          </Link>
        )}
      </div>
      {roots.length === 0 ? (
        <p className="m-0 text-sm text-muted">The Leadership Accountability Chart has no seats yet.</p>
      ) : (
        roots.map((r) => (
          <div key={r.id} className="lt-root-wrap">
            <div className="lt-root">
              <SeatBox seat={r} />
            </div>
            {r.children.length > 0 && (
              <ul className="lt-children" aria-label={`Reports to ${r.title || "this seat"}`}>
                {r.children.map((c) => (
                  <li key={c.id}>
                    <Branch seat={c} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))
      )}
    </section>
  );
}
