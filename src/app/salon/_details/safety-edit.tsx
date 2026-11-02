"use client";

import { SYSTEM_KEYS } from "@/lib/salon/calc";
import { ROW_KINDS, type FieldDef, type RowKindDef } from "@/lib/salon/edit";
import type { Door, Fixture, RowMeta, Salon, SalonDataset } from "@/lib/salon/types";
import { AddRow, RemovedRows, RowEditor } from "./row-edit";

const fixtureKeyOptions = Object.entries(SYSTEM_KEYS).map(([value, name]) => ({ value, label: `${value} · ${name}` }));

const show = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));

export function Section<T>({
  def,
  code,
  rows,
  ids,
  metaOf,
  summary,
  value,
  required,
  options,
  defaults,
}: {
  def: RowKindDef;
  /** The salon's code, or "" for portfolio-wide rows (actions, billbacks). */
  code: string;
  rows: T[];
  ids: string[] | undefined;
  metaOf: (id: string) => RowMeta | undefined;
  summary: (row: T) => string;
  value: (row: T, f: FieldDef) => unknown;
  required: string[];
  options?: Record<string, { value: string; label: string }[]>;
  defaults?: Record<string, string>;
}) {
  const usable = ids && ids.length === rows.length;
  return (
    <details open data-testid={`${def.kind}-section`}>
      <summary>
        <b>
          {def.plural[0].toUpperCase() + def.plural.slice(1)} ({rows.length})
        </b>
      </summary>
      <div style={{ margin: "8px 0" }}>
        <AddRow def={def} code={code} required={required} options={options} defaults={defaults} />
      </div>
      <ul className="ed-history-list">
        {usable
          ? rows.map((row, i) => {
              const id = ids[i];
              const meta = metaOf(id);
              if (!meta) return null;
              return (
                <li key={id}>
                  <details>
                    <summary data-testid={`${def.kind}-${id}-summary`}>{summary(row)}</summary>
                    <RowEditor
                      def={def}
                      id={id}
                      meta={meta}
                      initialOf={(f) => (f.kind === "boolean" ? value(row, f) === true : value(row, f) == null ? "" : String(value(row, f)))}
                      shownOf={(f) => show(value(row, f))}
                      options={options}
                    />
                  </details>
                </li>
              );
            })
          : null}
      </ul>
      <RemovedRows def={def} code={code || "*"} count={rows.length} />
    </details>
  );
}

/** Fixtures (map markers), doors and the map legend of one salon, shown while Edit is on. */
export function SafetyEditor({ s, data }: { s: Salon; data: SalonDataset }) {
  const ids = data.ids;
  return (
    <div className="card" data-hub-addition="" data-testid="safety-editor" style={{ marginTop: 18 }}>
      <h3>Edit map markers, doors and legend</h3>
      <div className="note" style={{ marginTop: 0 }}>
        Positions are map coordinates (-1000 to 5000). Counts on the cards above follow the fixtures you add or remove.
      </div>
      <Section<Fixture>
        def={ROW_KINDS.fixture}
        code={s.code}
        rows={s.fixtures}
        ids={ids?.fixtures?.[s.code]}
        metaOf={(id) => data.meta?.fixtures?.[id]}
        summary={(f) => `${f.key} · ${f.what} (${f.x}, ${f.y})`}
        value={(f, field) => ({ key: f.key, what: f.what, x: f.x, y: f.y, inside: f.inside })[field.key as "key" | "what" | "x" | "y" | "inside"]}
        required={["key", "x", "y"]}
        options={{ key: fixtureKeyOptions }}
      />
      <Section<Door>
        def={ROW_KINDS.door}
        code={s.code}
        rows={s.doors}
        ids={ids?.doors?.[s.code]}
        metaOf={(id) => data.meta?.doors?.[id]}
        summary={(d) => `${d.label} (${d.x}, ${d.y})`}
        value={(d, field) => d[field.key as keyof Door]}
        required={["label", "x", "y", "w", "h"]}
      />
      <Section<string>
        def={ROW_KINDS.legend}
        code={s.code}
        rows={s.legend}
        ids={ids?.legend_items?.[s.code]}
        metaOf={(id) => data.meta?.legend_items?.[id]}
        summary={(l) => l}
        value={(l) => l}
        required={["item"]}
      />
    </div>
  );
}
