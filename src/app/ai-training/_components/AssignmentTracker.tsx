"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { Button, Card, CardTitle, EmptyState, Field, cx, inputClass } from "@/components/ui";
import {
  HALF_STATUS_LABEL,
  boxOf,
  cadenceOf,
  changePerson,
  currentSummary,
  extensionText,
  formatDay,
  gridGroups,
  peopleOn,
  periodKey,
  periodLabel,
  periodRange,
  personTotals,
  sortPeople,
  statusOf,
  sentDays,
  submissionCount,
  toReview,
  trackerBoxes,
  unmatchedSubmitters,
  type AssignmentChange,
  type AssignmentPeriod,
  type AssignmentPerson,
  type AssignmentTracker,
  type Boxes,
  type Cadence,
  type HalfStatus,
} from "@/lib/ai-training/assignments";

import { addAssignmentPeopleAction, removeAssignmentPersonAction, setAssignmentMarkAction, setAssignmentPersonAction, type ActionResult } from "../actions";
import { formatWhen } from "./SubmissionList";

/**
 * AI TRAINING -> ASSIGNMENTS in the Hub (Pau, 15 Dec 2026: "add it"; the AI Training reviewer's rules of 29 Dec 2026 are in
 * src/lib/ai-training/assignments.ts). Submitted and approved work fills in by itself, from the Hub, Ask Sunny and Ask
 * Bubbles. This is the one place the tracker is changed: a box opens, the change is confirmed, and the database keeps it
 * in the change history. Shown to AI Training editors only (the page decides; the database checks again).
 */

const PILL: Record<HalfStatus, string> = {
  // Green done, red missing (Pau, 30 Dec 2026). The words and the tick still say it without the colour.
  done: "bg-[#d5edd3] text-[#14532d] ring-[#14532d]/20",
  done_late: "bg-[#d5edd3] text-[#14532d] ring-2 ring-bronze",
  extended: "bg-sunny text-bronze-deep ring-bronze/30",
  submitted: "bg-white/80 text-bronze-deep ring-bronze/50",
  submitted_late: "bg-white/80 text-bronze-deep ring-2 ring-bronze",
  due: "bg-warn text-warn-ink ring-ink/10",
  missing: "bg-[#f9d5d2] text-[#8a1c1c] ring-[#8a1c1c]/25",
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

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  function run<T>(work: () => Promise<ActionResult<T>>, done = "Saved", onDone?: () => void) {
    setMessage(null);
    start(async () => {
      const result = await work();
      if (!result.ok) {
        setMessage({ tone: "error", text: result.message });
      } else {
        setMessage({ tone: "ok", text: done });
        router.refresh();
        onDone?.();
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

/** The box being looked at. */
interface Open {
  person: AssignmentPerson;
  period: AssignmentPeriod;
}

export function AssignmentTrackerPanel({ tracker, today }: { tracker: AssignmentTracker; today: string }) {
  const boxes = useMemo(() => trackerBoxes(tracker), [tracker]);
  const [open, setOpen] = useState<Open | null>(null);
  const [saved, setSaved] = useState("");
  const show = (person: AssignmentPerson, period: AssignmentPeriod) => {
    setSaved("");
    setOpen({ person, period });
  };
  const weekly = peopleOn(tracker.people, "week").length > 0;

  return (
    <div className="flex flex-col gap-4">
      {tracker.people.length ? (
        <>
          <Summary tracker={tracker} today={today} cadence="half" onOpen={show} />
          {weekly ? <Summary tracker={tracker} today={today} cadence="week" onOpen={show} /> : null}
        </>
      ) : (
        <EmptyState>
          No one is on the tracker yet. Add names under People below. Each person has two AI assignments a month: the 1st to 15th, and the 16th to month end.
        </EmptyState>
      )}
      <p role="status" className="m-0 min-h-5 text-[13px] text-muted">{saved}</p>
      <Grid tracker={tracker} boxes={boxes} today={today} cadence="half" onOpen={show} />
      {weekly ? <Grid tracker={tracker} boxes={boxes} today={today} cadence="week" onOpen={show} /> : null}
      <People people={tracker.people} />
      <History tracker={tracker} />
      {open ? (
        <BoxDialog key={`${open.person.id}|${periodKey(open.period)}`} {...open} tracker={tracker} boxes={boxes} today={today} onClose={() => setOpen(null)} onSaved={(text) => { setOpen(null); setSaved(text); }} />
      ) : null}
    </div>
  );
}

/* ---------------- this half, this week ---------------- */

type OnOpen = (person: AssignmentPerson, period: AssignmentPeriod) => void;

function Summary({ tracker, today, cadence, onOpen }: { tracker: AssignmentTracker; today: string; cadence: Cadence; onOpen: OnOpen }) {
  const now = currentSummary(tracker, today, cadence);
  const pct = now.counted ? Math.round((now.done.length / now.counted) * 100) : 0;
  const list = (people: AssignmentPerson[]) =>
    people.map((p) => (
      <Button key={p.id} variant="outline" onClick={() => onOpen(p, now.period)} aria-label={`Open ${p.name}, ${now.label}`}>
        {p.name}
      </Button>
    ));
  if (!now.counted) return null;

  return (
    <Card>
      <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
        <div className="min-w-[180px]">
          <p className="m-0 text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">{cadence === "week" ? `Weekly people · ${now.label}` : `This half · ${now.label}`}</p>
          <p className="m-0 mt-2 text-3xl font-semibold text-ink tabular-nums">
            {now.done.length}
            <span className="ml-1.5 text-sm font-normal text-muted">of {now.counted} done</span>
          </p>
          <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${pct}% done`} className="mt-3 h-2 w-44 max-w-full overflow-hidden rounded-full bg-line/50">
            <div className="h-full rounded-full bg-bronze" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="flex min-w-[220px] flex-1 flex-col gap-4">
          <div>
            <p className="m-0 mb-2 text-[13px] font-semibold text-ink">Still to do{now.due.length ? ` (${now.due.length})` : ""}</p>
            <div className="flex flex-wrap gap-2">
              {now.due.length ? list(now.due) : <Pill status="done">{now.submitted.length ? "Everyone else has sent theirs or has more time" : "Everyone is done or has more time"}</Pill>}
            </div>
          </div>
          {now.submitted.length ? (
            <div>
              <p className="m-0 mb-2 text-[13px] font-semibold text-ink">
                Submitted, waiting for approval ({now.submitted.length})
                <span className="font-normal text-muted"> · approving it in Manage training marks it done</span>
              </p>
              <div className="flex flex-wrap gap-2">{list(now.submitted)}</div>
            </div>
          ) : null}
          {now.extended.length ? (
            <div>
              <p className="m-0 mb-2 text-[13px] font-semibold text-ink">More time ({now.extended.length})</p>
              <div className="flex flex-wrap gap-2">{list(now.extended)}</div>
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

/* ---------------- the grids ---------------- */

/** Months shown at once; older ones are a click away. */
const VISIBLE_MONTHS: Record<Cadence, number> = { half: 6, week: 3 };

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

function Grid({ tracker, boxes, today, cadence, onOpen }: { tracker: AssignmentTracker; boxes: Boxes; today: string; cadence: Cadence; onOpen: OnOpen }) {
  const [skip, setSkip] = useState(0);
  const all = gridGroups(today, cadence);
  const size = VISIBLE_MONTHS[cadence];
  const groups = all.slice(skip, skip + size);
  const people = peopleOn(tracker.people, cadence);
  const unmatched = useMemo(() => (cadence === "half" ? unmatchedSubmitters(tracker) : []), [tracker, cadence]);
  const columns = 5 + groups.reduce((n, g) => n + g.columns.length, 0);
  const word = cadence === "week" ? "week" : "half";
  const cell = "border-t border-line/60 px-3 py-2";

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>{cadence === "week" ? "Weekly grid" : "Monthly grid"}</CardTitle>
          <p className="m-0 max-w-3xl text-[13px] text-muted">
            {cadence === "week" ? "One assignment a week, Monday to Sunday. " : "Two assignments a month, whatever lesson each person is on. "}
            Submitted and approved work fills in by itself, from the Leadership Hub, Ask Sunny and Ask Bubbles, and fills a missed {word} first. Select a box to see its submissions, give more time or change it.
          </p>
        </div>
        {all.length > size ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={skip === 0} onClick={() => setSkip(Math.max(0, skip - size))}>
              ‹ Newer
            </Button>
            <Button variant="outline" disabled={skip + size >= all.length} onClick={() => setSkip(skip + size)}>
              Older ›
            </Button>
          </div>
        ) : null}
      </div>
      {tracker.unreachable?.length ? (
        <p role="status" className="m-0 text-[13px] font-semibold text-warn-ink">
          Could not read submissions from {tracker.unreachable.join(" or ")} just now, so work sent there may not show yet.
        </p>
      ) : null}

      <div className="mt-2 overflow-x-auto rounded-xl ring-1 ring-line/60">
        <table aria-label={cadence === "week" ? "Weekly grid" : "Monthly grid"} className="w-full border-separate border-spacing-0 text-center text-[12.5px] tabular-nums">
          <thead className="bg-white/50 text-[11px] tracking-wide text-muted uppercase">
            <tr>
              <th scope="col" rowSpan={2} className="sticky left-0 z-10 min-w-[160px] bg-[#fbf7ef] px-3 py-2 text-left font-semibold">Name</th>
              {["Done", "Missing", "Late", "Extended"].map((h) => (
                <th key={h} scope="col" rowSpan={2} className="px-3 py-2 font-semibold">{h}</th>
              ))}
              {groups.map((g) => (
                <th key={g.key} scope="colgroup" colSpan={g.columns.length} className={cx("border-l border-line/60 px-3 pt-2 font-semibold whitespace-nowrap text-ink", g.current && "bg-sunny/60")}>
                  {g.label}
                </th>
              ))}
            </tr>
            <tr>
              {groups.map((g) =>
                g.columns.map((c, i) => (
                  <th key={periodKey(c.period)} scope="col" className={cx("px-3 pb-2 font-normal whitespace-nowrap normal-case", i === 0 && "border-l border-line/60", g.current && "bg-sunny/60")}>{c.label}</th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {people.length === 0 ? (
              <tr>
                <td colSpan={columns} className="px-3 py-8 text-muted">No one to track yet.</td>
              </tr>
            ) : null}
            {people.map((person, i) => {
              const totals = personTotals(person, boxes, today);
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
                    <td className={cx(cell, "font-semibold text-ink")}>{totals.done}</td>
                    <td className={cx(cell, totals.missing ? "font-semibold text-[#8a1c1c]" : "text-muted")}>{totals.missing}</td>
                    <td className={cx(cell, totals.late ? "font-semibold text-ink" : "text-muted")}>{totals.late}</td>
                    <td className={cx(cell, totals.extended ? "font-semibold text-ink" : "text-muted")}>{totals.extended}</td>
                    {groups.map((g) =>
                      g.columns.map((c, n) => (
                        <td key={periodKey(c.period)} className={cx("border-t border-line/60 px-1.5 py-1.5 align-top", n === 0 && "border-l", g.current && "bg-sunny/25")}>
                          <GridBox person={person} period={c.period} boxes={boxes} today={today} onOpen={onOpen} />
                        </td>
                      )),
                    )}
                  </tr>
                </Fragment>
              );
            })}
            {people.length ? (
              <tr className="bg-white/50 text-muted">
                <th scope="row" colSpan={5} className="border-t border-line/60 px-3 py-2 text-left text-[12.5px] font-semibold">Submissions in each {word}</th>
                {groups.map((g) =>
                  g.columns.map((c, n) => (
                    <td key={periodKey(c.period)} className={cx("border-t border-line/60 px-3 py-2 font-semibold text-ink", n === 0 && "border-l")}>{submissionCount(people, c.period, boxes)}</td>
                  )),
                )}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {cadence === "half" ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-muted">
          <span className="flex items-center gap-1.5"><Pill status="done"><Tick />Done</Pill> submission approved, or marked by hand</span>
          <span className="flex items-center gap-1.5"><Pill status="done_late"><Tick />Done, late</Pill> approved, sent after the due date</span>
          <span className="flex items-center gap-1.5"><Pill status="submitted">Submitted</Pill> sent, waiting for approval</span>
          <span className="flex items-center gap-1.5"><Pill status="due">Due</Pill> not sent yet</span>
          <span className="flex items-center gap-1.5"><Pill status="extended">More time</Pill> has a new due date</span>
          <span className="flex items-center gap-1.5"><Pill status="missing">Missing</Pill> due date passed, nothing sent</span>
        </div>
      ) : null}
      {unmatched.length ? (
        <p className="m-0 mt-3 text-[12.5px] text-muted">
          Submitted, but not matched to a name on the roster (add them below, or use the same name they sign in with):{" "}
          {unmatched.map((u) => `${u.name} (${u.app})`).join(", ")}.
        </p>
      ) : null}
    </Card>
  );
}

const shortDay = (day: string) => formatDay(day).replace(/, \d+$/, "");

function GridBox({ person, period, boxes, today, onOpen }: { person: AssignmentPerson; period: AssignmentPeriod; boxes: Boxes; today: string; onOpen: OnOpen }) {
  const status = statusOf(person, period, boxes, today);
  if (status === "not_started") return <span className="text-muted" title="Before their start date">–</span>;
  if (status === "upcoming") return <Pill status="upcoming" className="w-full">–</Pill>;
  const box = boxOf(boxes, person, period);
  const sent = sentDays(box);
  const isDone = status === "done" || status === "done_late";
  const waiting = isDone ? toReview(box) : 0;
  const notes = [
    sent.length > 0 && `sent ${sent.map(shortDay).join(", ")}`,
    status === "extended" && box.extension?.dueOn && `new due date ${shortDay(box.extension.dueOn)}`,
    status !== "extended" && box.extension && "had more time",
    box.submissions.length > 0 && plural(box.submissions.length, "submission"),
    waiting > 0 && `${waiting} to review`,
  ].filter((n): n is string => !!n);
  return (
    <button
      type="button"
      onClick={() => onOpen(person, period)}
      aria-label={`${person.name}, ${periodLabel(period)}: ${[HALF_STATUS_LABEL[status], ...notes].join("; ")}`}
      className="block w-full rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze"
    >
      <Pill status={status} className="w-full hover:brightness-95">
        {isDone ? <Tick /> : null}
        {HALF_STATUS_LABEL[status]}
      </Pill>
      {notes.map((n) => (
        <span key={n} className="mt-0.5 block mx-auto max-w-[130px] text-[11px] leading-tight text-balance text-muted first-letter:uppercase">{n}</span>
      ))}
    </button>
  );
}

/* ---------------- one box: what is in it, and changing it ---------------- */

type Step = "look" | "done" | "extended" | "clear";
const SUBMISSION_WORDS = { pending: "waiting for approval", approved: "approved", changes_requested: "changes requested" };

function BoxDialog({ person, period, tracker, boxes, today, onClose, onSaved }: Open & { tracker: AssignmentTracker; boxes: Boxes; today: string; onClose: () => void; onSaved: (text: string) => void }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [step, setStep] = useState<Step>("look");
  const box = boxOf(boxes, person, period);
  const [requestedOn, setRequestedOn] = useState(box.extension?.requestedOn ?? today);
  const [dueOn, setDueOn] = useState(box.extension?.dueOn ?? "");
  const [approvedBy, setApprovedBy] = useState(box.extension?.approvedBy ?? "");
  const { pending, message, run } = useAction();
  const status = statusOf(person, period, boxes, today);
  const label = periodLabel(period);
  const end = periodRange(period).end;
  const waiting = toReview(box);
  const approved = box.submissions.some((p) => p.submission.status === "approved");
  const changes = (tracker.changes ?? []).filter(
    (c) => (c.personId === person.id && c.period && periodKey(c.period) === periodKey(period)) || (c.submissionId && box.submissions.some((p) => p.submission.id === c.submissionId)),
  );
  useEffect(() => closeRef.current?.focus(), []);

  const save = (state: "done" | "extended" | null, text: string) =>
    run(
      () => setAssignmentMarkAction({ personId: person.id, period, state, ...(state === "extended" ? { extension: { requestedOn, dueOn, approvedBy } } : {}) }),
      text,
      () => onSaved(text),
    );
  const clearWords = box.markedDone ? (box.extension ? "Remove the Done mark and more time" : "Remove the Done mark") : "Remove more time";
  const confirm = (question: string, yes: string, go: () => void, ready = true) => (
    <div className="flex flex-col gap-3 rounded-xl bg-cream p-4">
      <p className="m-0 text-sm font-semibold">{question}</p>
      <p className="m-0 text-[13px] text-muted">Your name and the time are kept in the change history.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={pending || !ready} onClick={go}>{pending ? "Saving…" : yes}</Button>
        <Button variant="outline" disabled={pending} onClick={() => setStep("look")}>Go back</Button>
      </div>
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onKeyDown={(e) => e.key === "Escape" && !pending && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-[90vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-2xl bg-white p-6 text-ink shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="m-0 text-lg font-bold">{person.name}</h2>
            <p className="m-0 text-sm text-muted">{label}</p>
          </div>
          <Pill status={status}>{HALF_STATUS_LABEL[status]}</Pill>
        </div>

        <div className="text-sm">
          <p className="m-0 font-semibold">{plural(box.submissions.length, "submission")}</p>
          {box.submissions.length ? (
            <ul className="m-0 mt-1 list-none p-0 text-[13px]">
              {box.submissions.map((p, i) => (
                <li key={p.submission.id ?? i}>
                  Sent {formatDay(p.submission.day)} in {p.submission.app}: {SUBMISSION_WORDS[p.submission.status]}{p.late ? ", late" : ""}
                </li>
              ))}
            </ul>
          ) : box.markedDone ? <p className="m-0 mt-1 text-[13px] text-muted">Marked done by hand.</p> : null}
          {box.extension ? <p className="m-0 mt-2 text-[13px]"><strong>More time:</strong> {extensionText(box.extension)}.</p> : null}
        </div>

        {step === "look" ? (
          <div className="flex flex-col gap-2">
            {waiting && !approved ? (
              <p className="m-0 text-[13px]">
                This reads Done once you approve the submission in <Link href="/ai-training/manage?tab=submissions" className="text-bronze-deep underline underline-offset-2">Manage training</Link>.
              </p>
            ) : null}
            {box.submissions.length ? <p className="m-0 text-[13px] text-muted">If a submission was for another period, change its “Counts for” in Manage training.</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setStep("extended")}>{box.extension ? "Change more time" : "Give more time"}</Button>
              {!waiting && !approved && !box.markedDone ? <Button variant="outline" onClick={() => setStep("done")}>Mark done by hand</Button> : null}
              {box.markedDone || box.extension ? <Button variant="outline" onClick={() => setStep("clear")}>{clearWords}</Button> : null}
            </div>
          </div>
        ) : step === "done" ? (
          confirm(`Mark ${person.name} done for ${label}, with no approved submission?`, "Yes, mark it done", () => save("done", `${person.name}, ${label}: marked done`))
        ) : step === "clear" ? (
          confirm(`${clearWords} for ${person.name}, ${label}?`, "Yes, remove it", () => save(null, `${person.name}, ${label}: mark removed`))
        ) : (
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date requested">
                <input type="date" value={requestedOn} onChange={(e) => setRequestedOn(e.target.value)} className={inputClass} />
              </Field>
              <Field label={`New due date (was ${shortDay(end)})`}>
                <input type="date" min={nextDay(end)} value={dueOn} onChange={(e) => setDueOn(e.target.value)} className={inputClass} />
              </Field>
            </div>
            <Field label="Approved by (blank = you)">
              <input value={approvedBy} maxLength={120} onChange={(e) => setApprovedBy(e.target.value)} className={inputClass} />
            </Field>
            {confirm(
              `Give ${person.name} more time for ${label}${dueOn > end ? `, until ${formatDay(dueOn)}` : ""}?`,
              "Yes, give more time",
              () => save("extended", `${person.name}, ${label}: more time until ${formatDay(dueOn)}`),
              !!requestedOn && dueOn > end,
            )}
          </div>
        )}
        {message?.tone === "error" ? <Message message={message} /> : null}

        {changes.length ? (
          <div>
            <p className="m-0 text-sm font-semibold">Changes to this box</p>
            <ChangeList changes={changes.slice(0, 8)} tracker={tracker} />
          </div>
        ) : null}
        <div className="flex justify-end">
          <Button ref={closeRef} onClick={onClose} disabled={pending}>Close</Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/* ---------------- change history ---------------- */

function ChangeList({ changes, tracker }: { changes: readonly AssignmentChange[]; tracker: AssignmentTracker }) {
  return (
    <ul className="m-0 mt-1 list-none divide-y divide-line/60 p-0 text-[13px]">
      {changes.map((c) => (
        <li key={c.id} className="py-2">
          <span className="font-semibold">{changePerson(tracker, c)}{c.period ? `, ${periodLabel(c.period)}` : ""}</span>: {c.before} → {c.after}
          <span className="block text-xs text-muted">{c.by ?? "Set up outside the Hub"} · {formatWhen(c.at)}</span>
        </li>
      ))}
    </ul>
  );
}

const CHANGES_SHOWN = 10;

function History({ tracker }: { tracker: AssignmentTracker }) {
  const [all, setAll] = useState(false);
  const changes = tracker.changes ?? [];
  return (
    <Card>
      <CardTitle>Change history</CardTitle>
      <p className="m-0 mt-1 text-[13px] text-muted">Every change to a box, a name or the period a submission counts for, newest first. Approvals are on each submission in Manage training.</p>
      {changes.length ? <ChangeList changes={all ? changes : changes.slice(0, CHANGES_SHOWN)} tracker={tracker} /> : <p className="m-0 mt-3 text-sm text-muted">No changes yet.</p>}
      {changes.length > CHANGES_SHOWN && !all ? <Button variant="outline" onClick={() => setAll(true)}>Show the latest {changes.length}</Button> : null}
    </Card>
  );
}

/* ---------------- people ---------------- */

function People({ people }: { people: readonly AssignmentPerson[] }) {
  const [names, setNames] = useState("");
  const [group, setGroup] = useState("");
  const [startDate, setStartDate] = useState("");
  const [armed, setArmed] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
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
                <div className="text-xs text-muted">{[p.group, cadenceOf(p) === "week" ? "Weekly" : "Twice a month", p.startDate ? `Started ${formatDay(p.startDate)}` : null].filter(Boolean).join(" · ")}</div>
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
                <span className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" onClick={() => setEditing(editing === p.id ? null : p.id)} aria-expanded={editing === p.id} aria-label={`Edit ${p.name}`}>
                    Edit
                  </Button>
                  <Button variant="outline" onClick={() => setArmed(p.id)} aria-label={`Remove ${p.name}`}>
                    Remove
                  </Button>
                </span>
              )}
              {editing === p.id ? <EditPerson person={p} onDone={() => setEditing(null)} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 py-4 text-sm text-muted">Nobody yet.</p>
      )}
    </Card>
  );
}

function EditPerson({ person, onDone }: { person: AssignmentPerson; onDone: () => void }) {
  const [cadence, setCadence] = useState<Cadence>(cadenceOf(person));
  const [startDate, setStartDate] = useState(person.startDate ?? "");
  const { pending, message, run } = useAction();
  return (
    <form
      className="flex w-full flex-wrap items-end gap-3 rounded-xl bg-cream p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setAssignmentPersonAction({ personId: person.id, cadence, startDate }), "Saved", onDone);
      }}
    >
      <Field label="How often">
        <select value={cadence} onChange={(e) => setCadence(e.target.value as Cadence)} className={inputClass}>
          <option value="half">Twice a month</option>
          <option value="week">Weekly, Monday to Sunday</option>
        </select>
      </Field>
      <Field label="Start date (optional)">
        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
      </Field>
      <Button type="submit" variant="primary" disabled={pending}>Save</Button>
      <Button variant="outline" disabled={pending} onClick={onDone}>Cancel</Button>
      <Message message={message} />
    </form>
  );
}
