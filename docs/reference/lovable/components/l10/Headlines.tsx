import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Headline } from "@/hooks/use-l10-meeting";
import { Plus, X } from "lucide-react";
import { useState } from "react";

interface Props {
  headlines: Headline[];
  setHeadlines: React.Dispatch<React.SetStateAction<Headline[]>>;
}

function Column({
  title,
  kind,
  items,
  onAdd,
  onRemove,
}: {
  title: string;
  kind: "customer" | "employee";
  items: Headline[];
  onAdd: (kind: "customer" | "employee", text: string) => void;
  onRemove: (id: string) => void;
}) {
  const [text, setText] = useState("");
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-soft)]">
      <h3 className="font-serif text-xl text-foreground">{title}</h3>
      <ul className="mt-3 flex flex-col gap-2">
        {items.map((h) => (
          <li
            key={h.id}
            className="group flex items-start justify-between gap-2 rounded-lg bg-secondary/50 px-3 py-2 text-sm"
          >
            <span className="flex-1">
              {h.text}{" "}
              <span className="text-xs text-muted-foreground">— {h.author}</span>
            </span>
            <button
              onClick={() => onRemove(h.id)}
              className="opacity-0 transition-opacity group-hover:opacity-100"
            >
              <X className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </li>
        ))}
        {items.length === 0 && (
          <li className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
            No headlines yet.
          </li>
        )}
      </ul>
      <div className="mt-3 flex items-center gap-2">
        <Input
          placeholder="Add a headline…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && text.trim()) {
              onAdd(kind, text.trim());
              setText("");
            }
          }}
        />
        <Button
          variant="secondary"
          size="icon"
          onClick={() => {
            if (text.trim()) {
              onAdd(kind, text.trim());
              setText("");
            }
          }}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export function Headlines({ headlines, setHeadlines }: Props) {
  const customer = headlines.filter((h) => h.kind === "customer");
  const employee = headlines.filter((h) => h.kind === "employee");

  const add = (kind: "customer" | "employee", text: string) =>
    setHeadlines((h) => [
      ...h,
      { id: Math.random().toString(36).slice(2, 10), kind, text, author: "You" },
    ]);
  const remove = (id: string) => setHeadlines((h) => h.filter((x) => x.id !== id));

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <Column title="Customer" kind="customer" items={customer} onAdd={add} onRemove={remove} />
      <Column title="Employee" kind="employee" items={employee} onAdd={add} onRemove={remove} />
    </div>
  );
}
