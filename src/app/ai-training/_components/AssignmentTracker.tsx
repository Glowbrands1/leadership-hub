"use client";

import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState, useTransition } from "react";
import { Button, Card, CardTitle, EmptyState, Field, cx, inputClass } from "@/components/ui";
import {
  HALF_STATUS_LABEL,
  TRACKER_START_MONTH,
  currentHalfSummary,
  formatDay,
  halfOf,
  markKey,
  monthIndex,
  monthInfo,
  nextMarkState,
  personTotals,
  sortPeople,
  statusOf,
  trackerMarks,
  unmatchedSubmitters,
  waitingReviews,
  type AssignmentMark,
  type AssignmentPerson,
  type AssignmentTracker,
  type Half,
  type HalfStatus,
  type MarkState,
} from "@/lib/ai-training/assignments";
import { addAssignmentPeopleAction, removeAssignmentPersonAction, setAssignmentMarkAction, type ActionResult } from "../actions";

/**
 * AI TRAINING -> ASSIGNMENTS in the Hub (Pau, 15 Dec 2026: "add it"): the twice-monthly AI assignment tracker that Ask
 * Sunny and Ask Bubbles have, in the Hub's look. Submitted and approved work fills in by itself, from the Hub, Ask
 * Sunny and Ask Bubbles. Shown to AI Training editors only (the page decides; the database checks again).
 */

const VISIBLE_MONTHS = 6;

const PILL: Record<HalfStatus, string> = {
  done: "bg-ok text-[#111111] ring-ink/10",
  done_late: "bg-ok text-[#111111] ring-bronze/60",
  extended: "bg-sunny text-bronze-deep ring-bronze/30",
  submitted: "bg-white/80 text-bronze-deep ring-bronze/50",
  submitted_late: "bg-white/80 text-bronze-deep ring-bronze/50",
  due: "bg-warn text-warn-ink ring-ink/10",
  missing: "bg-bad text-[#111111] ring-ink/10",
  upcoming: "bg-transparent text-muted ring-line border border-dashed border-line",
  not_started: "bg-transparent text-muted ring-line",
};

function Pill({ status, children, className }: { status: HalfStatus; children: React.ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex min-w-[76px] items-center justify-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap ring-1", PILL[status], className)}>
      {children}
    </span>
  );
}

const Tick = () => (
  <svg aria-hidden viewBox="0 0 12 12" className="size-3">
    <path d="M2.5 6.5l2.2 2.2 4.8-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const ToReview = ({ count }: { count: number }) => <span className="font-semibold">· {count} to review</span>;

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  function run<T>(work: () => Promise<ActionResult<T>>, done = "Saved", onFail?: () => void) {
    setMessage(null);
    start(async () => {
      const result = await work();
      if (!result.ok) {
        setMessage({ tone: "error", text: result.message });
        onFail?.();
      } else {
        setMessage({ tone: "ok", text: done });
        router.refresh();
      }
    });
  }
  return { pending, message, run };
}

function Message({ message }: { message: { tone: "ok" | "error"; text: string } | null }) {
  return (
    <p role="status" className={cx("m-0 min-h-5 text-[13px]", message?.tone === "error" ? "font-semibold text-[#8a1c1c]" : "text-muted")}>
      {message?.text ?? ""}
    </p>
  );
}

export function AssignmentTrackerPanel({ tracker, today }: { tracker: AssignmentTracker; today: string }) {
  /* Marks change on the screen at once; the server's rows replace them on refresh, and a failed save puts them back. */
  const [marks, setMarks] = useState<readonly AssignmentMark[]>(tracker.marks);
  const [fromServer, setFromServer] = useState(tracker.marks);
  if (fromServer !== tracker.marks) {
    setFromServer(tracker.marks);
    setMarks(tracker.marks);
  }
  const view = useMemo(
    () => ({ people: tracker.people, marks, submissions: tracker.submissions, unreachable: tracker.unreachable }),
    [tracker.people, marks, tracker.submissions, tracker.unreachable],
  );
  const { message, run } = useAction();

  function mark(person: AssignmentPerson, month: string, half: Half, state: MarkState | null) {
    const before = marks;
    setMarks([...marks.filter((m) => !(m.personId === person.id && m.month === month && m.half === half)), ...(state ? [{ personId: person.id, month, half, state }] : [])]);
    run(() => setAssignmentMarkAction({ personId: person.id, month, half, state }), "Saved", () => setMarks(before));
  }

  return (
    <div className="flex flex-col gap-4">
      <Summary tracker={view} today={today} onDone={(p, month, half) => mark(p, month, half, "done")} />
      <Grid tracker={view} today={today} message={message} onMark={mark} />
      <People people={tracker.people} />
    </div>
  );
}

/* ---------------- this half ---------------- */

function Summary({ tracker, today, onDone }: { tracker: AssignmentTracker; today: string; onDone: (person: AssignmentPerson, month: string, half: Half) => void }) {
  const now = currentHalfSummary(tracker, today);
  const counted = now.done.length + now.due.length + now.extended.length + now.submitted.length;
  const pct = counted ? Math.round((now.done.length / counted) * 100) : 0;

  if (!tracker.people.length) {
    return (
      <EmptyState>
        No one is on the tracker yet. Add names under People below. Each person has two AI assignments a month: the 1st to 15th, and the 16th to month end.
      </EmptyState>
    );
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
        <div className="min-w-[180px]">
          <p className="m-0 text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">This half · {now.label}</p>
          <p className="m-0 mt-2 text-3xl font-semibold text-ink tabular-nums">
            {now.done.length}
            <span className="ml-1.5 text-sm font-normal text-muted">of {counted} done</span>
          </p>
          <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${pct}% done`} className="mt-3 h-2 w-44 max-w-full overflow-hidden rounded-full bg-line/50">
            <div className="h-full rounded-full bg-bronze" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="flex min-w-[220px] flex-1 flex-col gap-4">
          <div>
            <p className="m-0 mb-2 text-[13px] font-semibold text-ink">
              Still to do{now.due.length ? ` (${now.due.length})` : ""}
              <span className="font-normal text-muted"> · select a name to mark it done</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {now.due.length ? (
                now.due.map((p) => (
                  <Button key={p.id} variant="outline" onClick={() => onDone(p, now.month, now.half)} aria-label={`Mark ${p.name} done for ${now.label}`}>
                    {p.name}
                  </Button>
                ))
              ) : (
                <Pill status="done">Everyone is done or has more time</Pill>
              )}
            </div>
          </div>
          {now.submitted.length ? (
            <div>
              <p className="m-0 mb-2 text-[13px] font-semibold text-ink">
                Submitted, waiting for approval ({now.submitted.length})
                <span className="font-normal text-muted"> · approving it in AI Training marks it done</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {now.submitted.map((p) => (
                  <Pill key={p.id} status="submitted">
                    {p.name}
                  </Pill>
                ))}
              </div>
            </div>
          ) : null}
          {now.extended.length ? (
            <div>
              <p className="m-0 mb-2 text-[13px] font-semibold text-ink">Asked for more time ({now.extended.length})</p>
              <div className="flex flex-wrap gap-2">
                {now.extended.map((p) => (
                  <Button key={p.id} variant="outline" onClick={() => onDone(p, now.month, now.half)} aria-label={`Mark ${p.name} done for ${now.label}`}>
                    {p.name}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

/* ---------------- the grid ---------------- */

function Grid({
  tracker,
  today,
  message,
  onMark,
}: {
  tracker: AssignmentTracker;
  today: string;
  message: { tone: "ok" | "error"; text: string } | null;
  onMark: (person: AssignmentPerson, month: string, half: Half, state: MarkState | null) => void;
}) {
  const first = monthIndex(TRACKER_START_MONTH);
  const current = monthIndex(halfOf(today).month);
  const thisMonthStart = Math.max(first, current - 1);
  const [offset, setOffset] = useState(thisMonthStart);
  const months = Array.from({ length: VISIBLE_MONTHS }, (_, i) => monthInfo(offset + i));
  const marks = useMemo(() => trackerMarks(tracker), [tracker]);
  const waiting = useMemo(() => waitingReviews(tracker), [tracker]);
  const unmatched = useMemo(() => unmatchedSubmitters(tracker), [tracker]);
  const people = sortPeople(tracker.people);
  const columns = 4 + VISIBLE_MONTHS * 2;

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>Monthly grid</CardTitle>
          <p className="m-0 text-[13px] text-muted">
            Submitted and approved work fills in by itself, from the Leadership Hub, Ask Sunny and Ask Bubbles. Select a box to change it: Due, Done, More time, then back. To change the period a submission counts for, open it in Manage training.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={offset <= first} onClick={() => setOffset((o) => Math.max(first, o - 1))}>
            ‹ Earlier
          </Button>
          <Button variant="outline" disabled={offset === thisMonthStart} onClick={() => setOffset(thisMonthStart)}>
            This month
          </Button>
          <Button variant="outline" onClick={() => setOffset((o) => o + 1)}>
            Later ›
          </Button>
        </div>
      </div>
      <Message message={message} />
      {tracker.unreachable?.length ? (
        <p role="status" className="m-0 text-[13px] font-semibold text-warn-ink">
          Could not read submissions from {tracker.unreachable.join(" or ")} just now, so work sent there may not show yet.
        </p>
      ) : null}

      <div className="mt-2 overflow-x-auto rounded-xl ring-1 ring-line/60">
        <table className="w-full border-separate border-spacing-0 text-center text-[12.5px] tabular-nums">
          <thead className="bg-white/50 text-[11px] tracking-wide text-muted uppercase">
            <tr>
              <th scope="col" rowSpan={2} className="sticky left-0 z-10 min-w-[160px] bg-[#fbf7ef] px-3 py-2 text-left font-semibold">Name</th>
              <th scope="col" rowSpan={2} className="px-3 py-2 font-semibold">Done</th>
              <th scope="col" rowSpan={2} className="px-3 py-2 font-semibold">Missing</th>
              <th scope="col" rowSpan={2} className="px-3 py-2 font-semibold">Late</th>
              {months.map((m) => (
                <th key={m.key} scope="colgroup" colSpan={2} className={cx("border-l border-line/60 px-3 pt-2 font-semibold whitespace-nowrap text-ink", m.index === current && "bg-sunny/60")}>
                  {m.label}
                </th>
              ))}
            </tr>
            <tr>
              {months.map((m) => (
                <Fragment key={m.key}>
                  <th scope="col" className={cx("border-l border-line/60 px-3 pb-2 font-normal whitespace-nowrap normal-case", m.index === current && "bg-sunny/60")}>1–15</th>
                  <th scope="col" className={cx("px-3 pb-2 font-normal whitespace-nowrap normal-case", m.index === current && "bg-sunny/60")}>16–{m.lastDay}</th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.length === 0 ? (
              <tr>
                <td colSpan={columns} className="px-3 py-8 text-muted">No one to track yet.</td>
              </tr>
            ) : null}
            {people.map((person, i) => {
              const totals = personTotals(person, marks, today);
              const heading = person.group && person.group !== (people[i - 1]?.group ?? null);
              return (
                <Fragment key={person.id}>
                  {heading ? (
                    <tr>
                      <td colSpan={columns} className="border-t border-line/60 bg-white/40 px-3 py-1.5 text-left text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">
                        {person.group}
                      </td>
                    </tr>
                  ) : null}
                  <tr>
                    <th scope="row" className="sticky left-0 z-10 border-t border-line/60 bg-[#fbf7ef] px-3 py-2 text-left text-[13px] font-semibold text-ink">{person.name}</th>
                    <td className="border-t border-line/60 px-3 py-2 font-semibold text-ink">{totals.done}</td>
                    <td className={cx("border-t border-line/60 px-3 py-2", totals.missing ? "font-semibold text-[#8a1c1c]" : "text-muted")}>{totals.missing}</td>
                    <td className={cx("border-t border-line/60 px-3 py-2", totals.late ? "font-semibold text-ink" : "text-muted")}>{totals.late}</td>
                    {months.map((m) =>
                      ([0, 1] as const).map((half) => {
                        const status = statusOf(person, m.key, half, marks, today);
                        const range = half === 0 ? "1st to 15th" : "16th to month end";
                        const box = marks.get(markKey(person.id, m.key, half));
                        const isDone = status === "done" || status === "done_late";
                        const more = isDone ? (waiting.get(markKey(person.id, m.key, half)) ?? 0) : 0;
                        const said = `${HALF_STATUS_LABEL[status]}${box === "approved" || box === "approved_late" ? " (submission approved)" : ""}${more ? `, ${more} more to review` : ""}`;
                        return (
                          <td key={`${m.key}-${half}`} className={cx("border-t border-line/60 px-1.5 py-1.5", half === 0 && "border-l", m.index === current && "bg-sunny/25")}>
                            {status === "not_started" ? (
                              <span className="text-muted" title="Before their start date">–</span>
                            ) : box === "approved" || box === "approved_late" ? (
                              <span role="img" aria-label={`${person.name}, ${m.label}, ${range}: ${said}`} title="Their AI Training submission was approved" className="block">
                                <Pill status={status} className="w-full">
                                  <Tick />
                                  {HALF_STATUS_LABEL[status]}
                                  {more ? <ToReview count={more} /> : null}
                                </Pill>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onMark(person, m.key, half, nextMarkState(box))}
                                aria-label={`${person.name}, ${m.label}, ${range}: ${said}`}
                                title={status === "submitted" || status === "submitted_late" ? "Submitted, waiting for approval" : undefined}
                                className="block w-full rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze"
                              >
                                <Pill status={status} className="w-full hover:brightness-95">
                                  {isDone ? <Tick /> : null}
                                  {status === "upcoming" ? "–" : HALF_STATUS_LABEL[status]}
                                  {more ? <ToReview count={more} /> : null}
                                </Pill>
                              </button>
                            )}
                          </td>
                        );
                      }),
                    )}
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-muted">
        <span className="flex items-center gap-1.5"><Pill status="done"><Tick />Done</Pill> submission approved, or marked complete</span>
        <span className="flex items-center gap-1.5"><Pill status="done_late"><Tick />Done (late)</Pill> approved, sent after the half ended</span>
        <span className="flex items-center gap-1.5"><Pill status="submitted">Submitted</Pill> sent, waiting for approval</span>
        <span className="flex items-center gap-1.5"><Pill status="due">Due</Pill> this half, not done yet</span>
        <span className="flex items-center gap-1.5"><Pill status="extended">More time</Pill> asked for an extension</span>
        <span className="flex items-center gap-1.5"><Pill status="missing">Missing</Pill> half ended, not done</span>
      </div>
      {unmatched.length ? (
        <p className="m-0 mt-3 text-[12.5px] text-muted">
          Submitted, but not matched to a name on the roster (add them below, or use the same name they sign in with):{" "}
          {unmatched.map((u) => `${u.name} (${u.app})`).join(", ")}.
        </p>
      ) : null}
    </Card>
  );
}

/* ---------------- people ---------------- */

function People({ people }: { people: readonly AssignmentPerson[] }) {
  const [names, setNames] = useState("");
  const [group, setGroup] = useState("");
  const [startDate, setStartDate] = useState("");
  const [armed, setArmed] = useState<string | null>(null);
  const add = useAction();
  const remove = useAction();
  const groups = [...new Set(people.map((p) => p.group).filter((g): g is string => !!g))].sort();
  const sorted = sortPeople(people);

  return (
    <Card>
      <CardTitle>People</CardTitle>
      <form
        className="mt-4 grid max-w-xl gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          add.run(() => addAssignmentPeopleAction({ names, group, startDate }), "Added to the roster");
          if (names.trim()) {
            setNames("");
            setStartDate("");
          }
        }}
      >
        <Field label="Add people, one name per line">
          <textarea rows={3} value={names} onChange={(e) => setNames(e.target.value)} placeholder={"First Last\nFirst Last"} className={cx(inputClass, "py-2")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Group (optional)">
            <input list="assign-groups" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="e.g. a team or department" className={inputClass} />
          </Field>
          <datalist id="assign-groups">
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
          <Field label="Start date, if they joined recently (optional)">
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={add.pending || !names.trim()}>
            Add to roster
          </Button>
          <Message message={add.message} />
        </div>
      </form>

      <Message message={remove.message} />
      {sorted.length ? (
        <ul className="m-0 list-none divide-y divide-line/60 p-0">
          {sorted.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold break-words text-ink">{p.name}</div>
                <div className="text-xs text-muted">{[p.group, p.startDate ? `Started ${formatDay(p.startDate)}` : null].filter(Boolean).join(" · ")}</div>
              </div>
              {armed === p.id ? (
                <span className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    disabled={remove.pending}
                    onClick={() => {
                      setArmed(null);
                      remove.run(() => removeAssignmentPersonAction({ personId: p.id }), `Removed ${p.name}`);
                    }}
                  >
                    Remove and clear their marks
                  </Button>
                  <Button variant="outline" onClick={() => setArmed(null)}>
                    Keep
                  </Button>
                </span>
              ) : (
                <Button variant="outline" onClick={() => setArmed(p.id)} aria-label={`Remove ${p.name}`}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 py-4 text-sm text-muted">Nobody yet.</p>
      )}
    </Card>
  );
}
