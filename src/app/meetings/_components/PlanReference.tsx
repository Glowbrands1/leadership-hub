import type { Vto } from "@/lib/meetings/types";

const Block = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-[10px] border border-line bg-white p-5 shadow-card">
    <h3 className="m-0 mb-2 text-base font-bold">{title}</h3>
    {children}
  </section>
);
const List = ({ items }: { items?: { id: string; text: string }[] }) =>
  items && items.length > 0 ? (
    <ul className="m-0 list-disc pl-5 text-sm">
      {items.map((i) => (
        <li key={i.id}>{i.text}</li>
      ))}
    </ul>
  ) : (
    <p className="m-0 text-sm text-muted">Nothing entered yet.</p>
  );

/** Reference tab: this meeting's Vision / Traction Organizer, read-only for now. */
export function PlanReference({ vto }: { vto: Vto }) {
  const values = vto.coreValues ?? [];
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <Block title="Core Values">
        {values.length === 0 ? (
          <p className="m-0 text-sm text-muted">Nothing entered yet.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
            {values.map((v) => (
              <li key={v.id}>
                <b>{v.name}</b>
                <div className="text-muted">{v.desc}</div>
              </li>
            ))}
          </ul>
        )}
      </Block>
      <Block title="Core Focus">
        <dl className="m-0 text-sm">
          {([["Purpose", vto.purpose], ["Niche", vto.niche], ["10-year target", vto.tenYear], ["Marketing strategy", vto.marketingStrategy]] as const).map(([label, value]) => (
            <div key={label} className="mb-2">
              <dt className="text-xs font-bold text-muted">{label}</dt>
              <dd className="m-0">{value || <span className="text-muted">Nothing entered yet.</span>}</dd>
            </div>
          ))}
        </dl>
      </Block>
      <Block title="3-Year Picture">
        <List items={vto.threeYear} />
      </Block>
      <Block title="1-Year Plan">
        <List items={vto.oneYear} />
      </Block>
    </div>
  );
}
