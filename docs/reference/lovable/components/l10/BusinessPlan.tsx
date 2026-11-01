import type { Rock, Seat, Vto, VtoItem, CoreValue } from "@/hooks/use-l10-meeting";
import { AccountabilityChart } from "@/components/l10/AccountabilityChart";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2 } from "lucide-react";

interface Props {
  meetingName: string;
  rocks: Rock[];
  seats: Seat[];
  setSeats: React.Dispatch<React.SetStateAction<Seat[]>>;
  vto: Vto;
  setVto: React.Dispatch<React.SetStateAction<Vto>>;
}

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
      <h3 className="font-serif text-2xl text-foreground">{title}</h3>
      {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
      <div className="mt-3">{children}</div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      {multiline ? (
        <Textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={2}
          className="resize-none bg-background text-sm"
        />
      ) : (
        <Input value={value} onChange={(e) => onChange(e.target.value)} className="bg-background text-sm" />
      )}
    </div>
  );
}

function ItemList({
  items,
  onChange,
  placeholder,
}: {
  items: VtoItem[];
  onChange: (next: VtoItem[]) => void;
  placeholder: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      {items.map((it) => (
        <div key={it.id} className="flex items-center gap-2">
          <Input
            value={it.text}
            placeholder={placeholder}
            onChange={(e) => onChange(items.map((x) => (x.id === it.id ? { ...x, text: e.target.value } : x)))}
            className="bg-background text-sm"
          />
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 flex-none text-muted-foreground hover:text-destructive"
            aria-label="Remove item"
            onClick={() => onChange(items.filter((x) => x.id !== it.id))}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button variant="secondary" size="sm" className="self-start" onClick={() => onChange([...items, { id: uid(), text: "" }])}>
        <Plus className="h-4 w-4" /> Add
      </Button>
    </div>
  );
}

export function BusinessPlan({ meetingName, rocks, seats, setSeats, vto, setVto }: Props) {
  const companyRocks = rocks.filter((r) => r.owner === "Company");
  const patch = (p: Partial<Vto>) => setVto((v) => ({ ...v, ...p }));
  const setValues = (coreValues: CoreValue[]) => patch({ coreValues });

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-xl border border-border bg-card p-6 shadow-[var(--shadow-soft)]">
        <div className="text-xs uppercase tracking-wider text-muted-foreground">
          Vision · Traction · Organizer
        </div>
        <h2 className="mt-1 font-serif text-3xl text-foreground">Business Plan</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Reference for the {meetingName}. Edits save and sync to everyone automatically.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card title="Core Values" subtitle="Who we are — hire, fire, review, reward by these.">
          <div className="flex flex-col gap-3">
            {vto.coreValues.map((cv) => (
              <div key={cv.id} className="rounded-lg bg-secondary/40 p-3">
                <div className="flex items-center gap-2">
                  <Input
                    value={cv.name}
                    placeholder="Value"
                    onChange={(e) => setValues(vto.coreValues.map((x) => (x.id === cv.id ? { ...x, name: e.target.value } : x)))}
                    className="bg-background text-sm font-semibold"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 flex-none text-muted-foreground hover:text-destructive"
                    aria-label="Remove core value"
                    onClick={() => setValues(vto.coreValues.filter((x) => x.id !== cv.id))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <Textarea
                  value={cv.desc}
                  rows={2}
                  placeholder="What it means in practice"
                  onChange={(e) => setValues(vto.coreValues.map((x) => (x.id === cv.id ? { ...x, desc: e.target.value } : x)))}
                  className="mt-2 resize-none bg-background text-xs"
                />
              </div>
            ))}
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              onClick={() => setValues([...vto.coreValues, { id: uid(), name: "", desc: "" }])}
            >
              <Plus className="h-4 w-4" /> Add value
            </Button>
          </div>
        </Card>

        <Card title="Core Focus" subtitle="Purpose, niche, and the long-term target.">
          <div className="space-y-3">
            <Field label="Purpose / Cause / Passion" value={vto.purpose} onChange={(v) => patch({ purpose: v })} multiline />
            <Field label="Niche" value={vto.niche} onChange={(v) => patch({ niche: v })} multiline />
            <Field label="10-Year Target" value={vto.tenYear} onChange={(v) => patch({ tenYear: v })} />
            <Field
              label="Marketing Strategy"
              value={vto.marketingStrategy}
              onChange={(v) => patch({ marketingStrategy: v })}
              multiline
            />
          </div>
        </Card>

        <Card title="3-Year Picture" subtitle="What the business looks like three years out.">
          <ItemList items={vto.threeYear} placeholder="e.g. $75M annual revenue" onChange={(threeYear) => patch({ threeYear })} />
        </Card>

        <Card title="1-Year Plan" subtitle="Goals for this year.">
          <ItemList items={vto.oneYear} placeholder="e.g. Grow revenue 20% YoY" onChange={(oneYear) => patch({ oneYear })} />
        </Card>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
        <h3 className="font-serif text-2xl text-foreground">Quarterly Rocks — Company</h3>
        <ul className="mt-3 flex flex-col gap-2">
          {companyRocks.length === 0 && (
            <li className="text-sm text-muted-foreground">
              No company rocks yet — add them from the Rock Review tab.
            </li>
          )}
          {companyRocks.map((r) => {
            const done = r.milestones.filter((m) => m.done).length;
            return (
              <li
                key={r.id}
                className="flex items-center justify-between rounded-lg bg-secondary/40 px-3 py-2 text-sm"
              >
                <span className="font-medium text-foreground">{r.title}</span>
                <span className="text-xs text-muted-foreground">
                  {done}/{r.milestones.length} milestones · {r.status}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <AccountabilityChart seats={seats} setSeats={setSeats} />
    </div>
  );
}
