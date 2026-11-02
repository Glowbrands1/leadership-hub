import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Seat } from "@/hooks/use-l10-meeting";
import { ChevronDown, ChevronRight, Plus, Trash2, UserPlus, X } from "lucide-react";
import { useMemo, useState } from "react";

interface Props {
  seats: Seat[];
  setSeats: React.Dispatch<React.SetStateAction<Seat[]>>;
}

const uid = () => Math.random().toString(36).slice(2, 10);

export function AccountabilityChart({ seats, setSeats }: Props) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [newRole, setNewRole] = useState<Record<string, string>>({});

  const childrenOf = useMemo(() => {
    const map = new Map<string | null, Seat[]>();
    for (const s of seats) {
      const list = map.get(s.parentId) ?? [];
      list.push(s);
      map.set(s.parentId, list);
    }
    return map;
  }, [seats]);

  const patch = (id: string, fields: Partial<Seat>) =>
    setSeats((xs) => xs.map((s) => (s.id === id ? { ...s, ...fields } : s)));

  const addSeat = (parentId: string | null) => {
    const title = (newRole[parentId ?? "root"] ?? "").trim();
    if (!title) return;
    setSeats((xs) => [...xs, { id: uid(), title, name: "", responsibilities: [], parentId }]);
    setNewRole((n) => ({ ...n, [parentId ?? "root"]: "" }));
  };

  /** Remove a seat and everything reporting to it. */
  const removeSeat = (id: string) =>
    setSeats((xs) => {
      const doomed = new Set([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const s of xs) {
          if (s.parentId && doomed.has(s.parentId) && !doomed.has(s.id)) {
            doomed.add(s.id);
            grew = true;
          }
        }
      }
      return xs.filter((s) => !doomed.has(s.id));
    });

  const addResp = (seat: Seat, text: string) => {
    const t = text.trim();
    if (!t) return;
    patch(seat.id, { responsibilities: [...seat.responsibilities, t] });
  };

  const renderSeat = (seat: Seat, depth: number) => {
    const kids = childrenOf.get(seat.id) ?? [];
    const isOpen = !collapsed[seat.id];
    return (
      <li key={seat.id} className="flex flex-col gap-2">
        <div
          className="rounded-xl border border-border bg-card p-3 shadow-[var(--shadow-soft)]"
          style={{ marginLeft: depth * 16 }}
        >
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCollapsed((c) => ({ ...c, [seat.id]: isOpen }))}
              className="text-muted-foreground hover:text-foreground"
              aria-label={isOpen ? "Collapse seat" : "Expand seat"}
            >
              {kids.length > 0 ? (
                isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />
              ) : (
                <span className="inline-block h-4 w-4" />
              )}
            </button>
            <Input
              value={seat.title}
              onChange={(e) => patch(seat.id, { title: e.target.value })}
              placeholder="Seat / role"
              className="h-8 flex-1 border-transparent bg-transparent px-1 text-sm font-semibold focus-visible:border-input focus-visible:bg-background"
            />
            <Input
              value={seat.name}
              onChange={(e) => patch(seat.id, { name: e.target.value })}
              placeholder="Who sits here"
              className="h-8 w-44 border-transparent bg-transparent px-1 text-sm text-muted-foreground focus-visible:border-input focus-visible:bg-background"
            />
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
              onClick={() => removeSeat(seat.id)}
              aria-label="Remove seat"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>

          {isOpen && (
            <div className="mt-2 space-y-2 pl-6">
              <ul className="flex flex-wrap gap-1.5">
                {seat.responsibilities.map((r, idx) => (
                  <li
                    key={`${seat.id}-${idx}`}
                    className="flex items-center gap-1 rounded-full bg-secondary/60 px-2.5 py-1 text-xs text-foreground"
                  >
                    {r}
                    <button
                      onClick={() =>
                        patch(seat.id, {
                          responsibilities: seat.responsibilities.filter((_, i) => i !== idx),
                        })
                      }
                      className="text-muted-foreground hover:text-destructive"
                      aria-label="Remove responsibility"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  placeholder="Add a role/responsibility + Enter"
                  className="h-8 max-w-xs bg-background text-xs"
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    addResp(seat, e.currentTarget.value);
                    e.currentTarget.value = "";
                  }}
                />
                <Input
                  placeholder="Add seat below + Enter"
                  value={newRole[seat.id] ?? ""}
                  onChange={(e) => setNewRole((n) => ({ ...n, [seat.id]: e.target.value }))}
                  onKeyDown={(e) => e.key === "Enter" && addSeat(seat.id)}
                  className="h-8 max-w-xs bg-background text-xs"
                />
                <Button size="sm" variant="outline" onClick={() => addSeat(seat.id)}>
                  <UserPlus className="h-3.5 w-3.5" /> Seat
                </Button>
              </div>
            </div>
          )}
        </div>

        {isOpen && kids.length > 0 && (
          <ul className="flex flex-col gap-2">{kids.map((k) => renderSeat(k, depth + 1))}</ul>
        )}
      </li>
    );
  };

  const roots = childrenOf.get(null) ?? [];

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-serif text-2xl text-foreground">Accountability Chart</h3>
          <p className="text-xs text-muted-foreground">
            One name per seat. Click any field to edit — changes save for the whole team.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Input
            placeholder="Add a top-level seat"
            value={newRole.root ?? ""}
            onChange={(e) => setNewRole((n) => ({ ...n, root: e.target.value }))}
            onKeyDown={(e) => e.key === "Enter" && addSeat(null)}
            className="h-8 w-52 bg-background text-xs"
          />
          <Button size="sm" variant="secondary" onClick={() => addSeat(null)}>
            <Plus className="h-3.5 w-3.5" /> Seat
          </Button>
        </div>
      </div>

      <ul className="mt-4 flex flex-col gap-2">
        {roots.length === 0 && (
          <li className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            No seats yet — add your first one above.
          </li>
        )}
        {roots.map((s) => renderSeat(s, 0))}
      </ul>
    </div>
  );
}
