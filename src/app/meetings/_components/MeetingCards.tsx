import { ButtonLink, Card } from "@/components/ui";
import { MEMBERS, cadenceLabel, isMeetingKey, pickerEntries } from "@/lib/meetings/config";
import { displayName } from "@/lib/meetings/doc";
import type { MeetingInfo } from "@/lib/meetings/types";

const LockIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
    <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </svg>
);

/**
 * All five meetings, in order. The ones the database lets this person open are cards with an Open link; the others are
 * locked cards with no link at all (the card words are public text; no meeting data is ever passed in for them).
 */
export function MeetingCards({ meetings }: { meetings: MeetingInfo[] }) {
  const entries = pickerEntries(meetings);
  return (
    <>
      <p className="m-0 text-sm text-muted">Only the meetings you&apos;re a member of are unlocked.</p>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4 p-0">
        {entries.map(({ info: m, locked }) => (
          <li key={m.key}>
            <Card aria-label={locked ? `${m.name} (locked)` : m.name} data-locked={locked ? "true" : undefined} className={locked ? "flex h-full flex-col gap-3 bg-cream/60 text-muted" : "flex h-full flex-col gap-3"}>
              <div>
                <h2 className="m-0 flex items-center gap-2 text-lg font-bold">
                  {locked && <LockIcon />}
                  {m.name}
                </h2>
                <p className="m-0 text-sm text-muted">
                  {m.team} · {cadenceLabel(m.key, m.cadence)}
                </p>
              </div>
              <p className="m-0 text-sm">{m.description}</p>
              {isMeetingKey(m.key) && (
                <ul aria-label="Members" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                  {MEMBERS[m.key].map((p) => (
                    <li key={p} title={displayName(p)} className="rounded-full bg-cream px-2.5 py-0.5 text-xs font-semibold">
                      {p}
                    </li>
                  ))}
                </ul>
              )}
              {locked ? (
                <>
                  <p className="m-0 text-sm font-semibold">Locked: you are not a member of this meeting</p>
                  <button type="button" disabled aria-disabled="true" className="mt-auto inline-flex min-h-11 cursor-not-allowed items-center self-start rounded-lg border border-line bg-cream px-4 text-sm font-semibold opacity-70">
                    Locked
                  </button>
                </>
              ) : (
                <ButtonLink variant="primary" href={`/meetings/${m.key}`} className="mt-auto self-start" aria-label={`Open ${m.name}`}>
                  Open meeting
                </ButtonLink>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
