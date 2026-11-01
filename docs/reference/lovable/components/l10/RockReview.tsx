import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { Rock, RockStatus } from "@/hooks/use-l10-meeting";
import { Archive, ArchiveRestore, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

interface Props {
  rocks: Rock[];
  setRocks: React.Dispatch<React.SetStateAction<Rock[]>>;
  /** Full names of this meeting's attendees; drives the owner picker. */
  attendees?: string[];
}

const STATUS: { key: RockStatus; label: string; classes: string }[] = [
  { key: "on-track", label: "On track", classes: "bg-primary/10 text-primary border-primary/30" },
  { key: "off-track", label: "Off track", classes: "bg-destructive/10 text-destructive border-destructive/30" },
  { key: "done", label: "Done", classes: "bg-accent/50 text-accent-foreground border-accent" },
];

const uid = () => Math.random().toString(36).slice(2, 10);

/** True when a date is in the past and the item isn't complete. */
function isOverdue(date?: string, complete?: boolean) {
  if (!date || complete) return false;
  return date < new Date().toISOString().slice(0, 10);
}


const OWNER_ORDER = [
  "Company",
  "Curt Bowen",
  "Madeline Patterson",
  "Marissa Lempka",
  "DJ Wade",
  "Colene Schildt",
  "Sarah Cotton",
  "Rachael Dugan",
  "Amber Needham",
  "Crystal",
  "Cory Frasier",
  "Caden",
  "Jon",
];

function RockCard({
  rock,
  setRocks,
  ownerOptions,
}: {
  rock: Rock;
  setRocks: React.Dispatch<React.SetStateAction<Rock[]>>;
  ownerOptions: string[];
}) {
  const [newMs, setNewMs] = useState("");
  const [newMsDate, setNewMsDate] = useState("");

  const setStatus = (status: RockStatus) =>
    setRocks((rs) => rs.map((r) => (r.id === rock.id ? { ...r, status } : r)));

  const setTitle = (title: string) =>
    setRocks((rs) => rs.map((r) => (r.id === rock.id ? { ...r, title } : r)));

  const setOwner = (owner: string) =>
    setRocks((rs) => rs.map((r) => (r.id === rock.id ? { ...r, owner } : r)));

  const setLead = (lead: string) =>
    setRocks((rs) => rs.map((r) => (r.id === rock.id ? { ...r, lead: lead || undefined } : r)));

  const setNotes = (notes: string) =>
    setRocks((rs) => rs.map((r) => (r.id === rock.id ? { ...r, notes: notes || undefined } : r)));



  const setDue = (dueDate: string) =>
    setRocks((rs) => rs.map((r) => (r.id === rock.id ? { ...r, dueDate: dueDate || undefined } : r)));


  const toggleMs = (mid: string) =>
    setRocks((rs) =>
      rs.map((r) =>
        r.id === rock.id
          ? { ...r, milestones: r.milestones.map((m) => (m.id === mid ? { ...m, done: !m.done } : m)) }
          : r,
      ),
    );

  const setMsText = (mid: string, text: string) =>
    setRocks((rs) =>
      rs.map((r) =>
        r.id === rock.id
          ? { ...r, milestones: r.milestones.map((m) => (m.id === mid ? { ...m, text } : m)) }
          : r,
      ),
    );

  const setMsDate = (mid: string, dueDate: string) =>
    setRocks((rs) =>
      rs.map((r) =>
        r.id === rock.id
          ? {
              ...r,
              milestones: r.milestones.map((m) =>
                m.id === mid ? { ...m, dueDate: dueDate || undefined } : m,
              ),
            }
          : r,
      ),
    );

  const removeMs = (mid: string) =>
    setRocks((rs) =>
      rs.map((r) =>
        r.id === rock.id ? { ...r, milestones: r.milestones.filter((m) => m.id !== mid) } : r,
      ),
    );

  const addMs = () => {
    if (!newMs.trim()) return;
    setRocks((rs) =>
      rs.map((r) =>
        r.id === rock.id
          ? {
              ...r,
              milestones: [
                ...r.milestones,
                { id: uid(), text: newMs.trim(), done: false, dueDate: newMsDate || undefined },
              ],
            }
          : r,
      ),
    );
    setNewMs("");
    setNewMsDate("");
  };

  const toggleArchive = () =>
    setRocks((rs) => rs.map((r) => (r.id === rock.id ? { ...r, archived: !r.archived } : r)));

  const removeRock = () => setRocks((rs) => rs.filter((r) => r.id !== rock.id));

  /** Copy this rock into another owner's section (e.g. carry a company rock as your own). */
  const duplicateTo = (owner: string) => {
    if (!owner) return;
    setRocks((rs) => [
      ...rs,
      {
        ...rock,
        id: uid(),
        owner,
        lead: owner === "Company" ? rock.lead : undefined,
        milestones: rock.milestones.map((m) => ({ ...m, id: uid(), done: false })),
      },
    ]);
  };


  const done = rock.milestones.filter((m) => m.done).length;
  const total = rock.milestones.length;

  const [open, setOpen] = useState(false);

  return (
    <div className={"border-b border-border/60 last:border-b-0" + (rock.archived ? " opacity-60" : "")}>
      <div className="flex items-center gap-3 px-3 py-2">
        <button
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
        >
          <ChevronRight
            className={
              "mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform " +
              (open ? "rotate-90" : "")
            }
          />
          <span className="min-w-0 text-sm font-medium text-foreground">
            {rock.title}
            {rock.owner === "Company" && rock.lead && (
              <span className="ml-2 rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-normal text-muted-foreground">
                {rock.lead}
              </span>
            )}
            {total > 0 && (
              <span className="ml-2 text-[11px] font-normal tabular-nums text-muted-foreground">
                {done}/{total}
              </span>
            )}
          </span>
        </button>

        <input
          type="date"
          value={rock.dueDate ?? ""}
          onChange={(e) => setDue(e.target.value)}
          title="Rock due date"
          className={
            "h-7 shrink-0 rounded-md border border-input bg-background px-1.5 text-[11px] tabular-nums " +
            (isOverdue(rock.dueDate, rock.status === "done")
              ? "border-destructive/40 text-destructive"
              : "text-muted-foreground")
          }
        />

        <select
          value={rock.status}
          onChange={(e) => setStatus(e.target.value as RockStatus)}
          title="Rock status"
          className={
            "h-7 shrink-0 rounded-full border px-2 text-[11px] font-medium " +
            (STATUS.find((s) => s.key === rock.status)?.classes ?? "")
          }
        >
          {STATUS.map((s) => (
            <option key={s.key} value={s.key} className="bg-background text-foreground">
              {s.label}
            </option>
          ))}
        </select>
      </div>


      {open && (
        <div className="px-3 pb-3 pl-9">
          <div className="mb-2">
            <div className="mb-1 text-[11px] font-medium text-muted-foreground">Rock title</div>
            <Input
              value={rock.title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Rock title…"
              aria-label="Rock title"
              className="bg-background text-sm font-medium"
            />
          </div>
          {total > 0 && (
            <ul className="flex flex-col">
              {rock.milestones.map((m) => (
                <li key={m.id} className="group flex items-center gap-2 py-1 text-sm">
                  <Checkbox checked={m.done} onCheckedChange={() => toggleMs(m.id)} />
                  <div className="relative min-w-0 flex-1">
                    <Input
                      value={m.text}
                      onChange={(e) => setMsText(m.id, e.target.value)}
                      aria-label="Milestone"
                      className={
                        "h-7 border-transparent bg-transparent px-1 text-sm hover:border-input focus-visible:bg-background " +
                        (m.done ? "text-muted-foreground" : "text-foreground")
                      }
                    />
                    {m.done && (
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-x-2 top-1/2 h-px bg-muted-foreground/60"
                      />
                    )}
                  </div>
                  <input
                    type="date"
                    value={m.dueDate ?? ""}
                    onChange={(e) => setMsDate(m.id, e.target.value)}
                    title="Milestone due date"
                    className={
                      "h-7 shrink-0 rounded-md border border-input bg-background px-1.5 text-[11px] tabular-nums " +
                      (isOverdue(m.dueDate, m.done)
                        ? "border-destructive/40 text-destructive"
                        : "text-muted-foreground")
                    }
                  />
                  <button
                    onClick={() => removeMs(m.id)}
                    className="opacity-0 transition-opacity group-hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-1.5 flex items-center gap-2">
            <Input
              value={newMs}
              onChange={(e) => setNewMs(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addMs()}
              placeholder="Add milestone…"
              className="h-8 bg-background text-sm"
            />
            <input
              type="date"
              value={newMsDate}
              onChange={(e) => setNewMsDate(e.target.value)}
              title="Milestone due date"
              className="h-8 shrink-0 rounded-md border border-input bg-background px-1.5 text-[11px] tabular-nums text-muted-foreground"
            />
            <Button size="sm" variant="ghost" onClick={addMs}>
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="mt-3">
            <div className="mb-1 text-[11px] font-medium text-muted-foreground">Notes</div>
            <textarea
              value={rock.notes ?? ""}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Context, blockers, updates…"
              rows={3}
              className="w-full resize-y rounded-md border border-input bg-background px-2 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
            <select
              value=""
              onChange={(e) => e.target.value && setOwner(e.target.value)}
              className="h-7 rounded-md border border-input bg-background px-1.5 text-[11px] text-muted-foreground"
            >
              <option value="">Move to…</option>
              {ownerOptions
                .filter((o) => o !== rock.owner)
                .map((o) => (
                  <option key={o} value={o}>
                    {o === "Company" ? "Company / Team rock" : o}
                  </option>
                ))}
            </select>

            <select
              value=""
              onChange={(e) => {
                duplicateTo(e.target.value);
                e.currentTarget.value = "";
              }}
              className="h-7 rounded-md border border-input bg-background px-1.5 text-[11px] text-muted-foreground"
            >
              <option value="">Duplicate to…</option>
              {ownerOptions
                .filter((o) => o !== rock.owner)
                .map((o) => (
                  <option key={o} value={o}>
                    {o === "Company" ? "Company / Team rock" : o}
                  </option>
                ))}
            </select>

            {rock.owner === "Company" && (
              <select
                value={rock.lead ?? ""}
                onChange={(e) => setLead(e.target.value)}
                title="Who leads this company rock"
                className="h-7 rounded-md border border-input bg-background px-1.5 text-[11px] text-muted-foreground"
              >
                <option value="">Lead: unassigned</option>
                {ownerOptions
                  .filter((o) => o !== "Company")
                  .map((o) => (
                    <option key={o} value={o}>
                      Lead: {o}
                    </option>
                  ))}
              </select>
            )}

            <div className="ml-auto flex items-center gap-1">
              <button
                title={rock.archived ? "Restore rock" : "Archive rock"}
                onClick={toggleArchive}
                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-secondary"
              >
                {rock.archived ? (
                  <ArchiveRestore className="h-3.5 w-3.5" />
                ) : (
                  <Archive className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                title="Delete rock"
                onClick={removeRock}
                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

        </div>

      )}
    </div>
  );
}

export function RockReview({ rocks, setRocks, attendees }: Props) {
  const ownerOptions = useMemo(
    () => ["Company", ...(attendees?.length ? attendees : OWNER_ORDER.slice(1))],
    [attendees],
  );
  const [newRock, setNewRock] = useState("");
  const [newOwner, setNewOwner] = useState("Company");
  const [newDue, setNewDue] = useState("");


  const [showArchived, setShowArchived] = useState(false);
  const archivedCount = useMemo(() => rocks.filter((r) => r.archived).length, [rocks]);

  const grouped = useMemo(() => {
    const map = new Map<string, Rock[]>();
    // Always show a Company section plus a section per meeting attendee.
    for (const o of ownerOptions) map.set(o, []);
    for (const r of rocks) {
      if (r.archived && !showArchived) continue;
      if (!map.has(r.owner)) map.set(r.owner, []);
      map.get(r.owner)!.push(r);
    }
    const ordered: [string, Rock[]][] = [];
    for (const o of OWNER_ORDER) {
      if (map.has(o)) ordered.push([o, map.get(o)!]);
    }
    for (const [k, v] of map) {
      if (!OWNER_ORDER.includes(k)) ordered.push([k, v]);
    }
    return ordered.filter(([o, v]) => ownerOptions.includes(o) || v.length > 0);
  }, [rocks, showArchived, ownerOptions]);



  const addRock = () => {
    if (!newRock.trim()) return;
    setRocks((rs) => [
      ...rs,
      {
        id: uid(),
        title: newRock.trim(),
        owner: newOwner,
        status: "on-track",
        milestones: [],
        dueDate: newDue || undefined,
      },
    ]);
    setNewRock("");
    setNewDue("");
  };


  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {grouped.map(([owner, list]) => (
        <section key={owner} className="overflow-hidden rounded-xl border border-border bg-card shadow-[var(--shadow-soft)]">
          <div className="flex items-baseline gap-2 border-b border-border bg-secondary/40 px-3 py-2">
            <h3 className="font-serif text-lg text-foreground">
              {owner === "Company" ? "Company Rocks" : `${owner}'s Rocks`}
            </h3>
            <span className="text-xs text-muted-foreground">
              {list.length} rock{list.length === 1 ? "" : "s"}
            </span>
          </div>
          {list.length === 0 ? (
            <div className="px-3 py-3 text-sm text-muted-foreground">
              {owner === "Company"
                ? "No company rocks yet — add one below with owner “Company”."
                : `No rocks for ${owner} yet — add one below, or duplicate a company rock here.`}
            </div>
          ) : (

            list.map((r) => (
              <RockCard key={r.id} rock={r} setRocks={setRocks} ownerOptions={ownerOptions} />
            ))
          )}
        </section>

      ))}


      {archivedCount > 0 && (
        <button
          onClick={() => setShowArchived((a) => !a)}
          className="self-start text-xs font-medium text-muted-foreground underline-offset-4 hover:underline"
        >
          {showArchived ? "Hide" : "Show"} archived ({archivedCount})
        </button>
      )}

      <div className="rounded-xl border border-dashed border-border bg-secondary/30 p-3">
        <div className="mb-2 text-xs font-medium text-muted-foreground">Add new rock</div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={newRock}
            onChange={(e) => setNewRock(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addRock()}
            placeholder="Rock title…"
            className="min-w-[240px] flex-1 bg-background"
          />
          <select
            value={newOwner}
            onChange={(e) => setNewOwner(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            {ownerOptions.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
          <input
            type="date"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            title="Rock due date"
            className="h-9 rounded-md border border-input bg-background px-2 text-sm text-muted-foreground"
          />

          <Button variant="secondary" onClick={addRock}>
            <Plus className="h-4 w-4" /> Add
          </Button>
        </div>
      </div>
    </div>
  );
}
