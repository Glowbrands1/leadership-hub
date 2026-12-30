"use client";

import { useMemo, useState } from "react";
import { Button, Card, cx, EmptyState, inputClass, PageHeader, tableClass, tableHeadClass } from "@/components/ui";
import type { PeopleData } from "@/lib/people/data.server";
import { APP_IDS, APP_NAMES, appSummary, hasAccess, hubAccessSummary, isTestAccount, mergePeople, usesApp, type AppId, type DistrictChange, type Person, type SaveInput, type SaveResult } from "@/lib/people/types";
import { DistrictsView } from "./DistrictsView";
import { PersonEditor } from "./PersonEditor";

type Show = "all" | "hub" | AppId | "off" | "test";
const SHOW: { id: Show; label: string }[] = [
  { id: "hub", label: "Leadership Hub" },
  { id: "sunny", label: "Ask Sunny" },
  { id: "bubbles", label: "Ask Bubbles" },
  { id: "all", label: "Everyone with access" },
  { id: "off", label: "No access or turned off" },
  { id: "test", label: "QA test accounts" },
];

const isShown = (p: Person, show: Exclude<Show, "test">) => (show === "all" ? hasAccess(p) : show === "off" ? !hasAccess(p) : usesApp(p, show));

export function PeopleScreen({
  data,
  save,
  resetPassword,
  changeDistrict,
  moveScorecard,
}: {
  data: PeopleData;
  save: (input: SaveInput) => Promise<SaveResult>;
  resetPassword: (userId: string) => Promise<SaveResult>;
  changeDistrict: (app: AppId, change: DistrictChange) => Promise<SaveResult>;
  moveScorecard: (from: string, to: string, salon: string, owner: string) => Promise<SaveResult>;
}) {
  const people = useMemo(
    () => mergePeople(data.hub.people, { sunny: data.apps.sunny.ok ? data.apps.sunny.directory.users : [], bubbles: data.apps.bubbles.ok ? data.apps.bubbles.directory.users : [] }),
    [data],
  );
  const [view, setView] = useState<"people" | "districts">("people");
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("hub");
  const [editing, setEditing] = useState<Person | "new" | null>(null);

  const q = query.trim().toLowerCase();
  const found = people.filter((p) => isTestAccount(p) === (show === "test") && (!q || [p.name, p.email, ...(p.hub?.emails ?? []), p.sunny?.email ?? "", p.bubbles?.email ?? ""].some((v) => v.toLowerCase().includes(q))));
  const rows = show === "test" ? found : found.filter((p) => isShown(p, show));
  // The list opens on people who can use the Hub (Pau, 30 Dec 2026: people without access need not be seen). Where the others are is always said.
  const others = show === "hub" ? found.filter((p) => !usesApp(p, "hub") && hasAccess(p)).length : 0;
  const off = show === "off" || show === "test" || !q ? 0 : found.filter((p) => !hasAccess(p)).length;

  const appCell = (p: Person, app: AppId) => {
    const res = data.apps[app];
    if (!res.ok) return <span className="text-muted">Not available</span>;
    const account = p[app];
    if (!account) return <span className="text-muted">No access</span>;
    if (account.status === "disabled") return <span className="text-muted">Turned off</span>;
    return (
      <>
        {appSummary(account, res.directory)}
        {account.status === "invited" && <span className="block text-xs text-muted">Invited, not signed in yet</span>}
      </>
    );
  };

  return (
    <>
      <PageHeader title="People">
        {view === "people" && (
          <Button variant="primary" onClick={() => setEditing("new")}>
            Add person
          </Button>
        )}
      </PageHeader>
      <div role="group" aria-label="View" className="flex gap-2">
        {(["people", "districts"] as const).map((v) => (
          <Button key={v} aria-pressed={view === v} className={view === v ? "bg-sunny" : undefined} onClick={() => setView(v)}>
            {v === "people" ? "People" : "Districts"}
          </Button>
        ))}
      </div>
      {APP_IDS.map((app) => {
        const res = data.apps[app];
        return res.ok ? null : (
          <p key={app} role="status" className="m-0 rounded-lg bg-sunny px-4 py-3 text-sm">
            {res.message} Its users cannot be seen or changed here until then.
          </p>
        );
      })}
      {view === "districts" ? (
        <DistrictsView data={data} change={changeDistrict} moveScorecard={moveScorecard} />
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <input type="search" aria-label="Search people" placeholder="Search by name or email" value={query} onChange={(e) => setQuery(e.target.value)} className={cx(inputClass, "w-80 max-w-full")} />
            <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value as Show)} className={cx(inputClass, "w-auto")}>
              {SHOW.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <span role="status" className="self-center text-sm text-muted">
              {rows.length} {rows.length === 1 ? "person" : "people"}
            </span>
          </div>
          {(others > 0 || off > 0) && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
              {others > 0 && (
                <span>
                  {others} more {others === 1 ? "person uses" : "people use"} only Ask Sunny or Ask Bubbles. <Button onClick={() => setShow("all")}>Show everyone with access</Button>
                </span>
              )}
              {off > 0 && (
                <span>
                  {off} {off === 1 ? "match has" : "matches have"} no access. <Button onClick={() => setShow("off")}>Show no access</Button>
                </span>
              )}
            </div>
          )}
          {rows.length === 0 ? (
            <EmptyState>Nobody matches.</EmptyState>
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className={cx(tableClass, "min-w-[860px]")}>
                <thead className={tableHeadClass}>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col">Leadership Hub</th>
                    <th scope="col">{APP_NAMES.sunny}</th>
                    <th scope="col">{APP_NAMES.bubbles}</th>
                    <th scope="col">
                      <span className="sr-only">Edit</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const meetings = p.hub ? data.hub.meetings.filter((m) => p.hub!.meetings[m.key] === "attends").map((m) => m.name) : [];
                    return (
                      <tr key={p.key} className="align-top">
                        <th scope="row">
                          {p.name}
                          <span className="block text-xs font-normal [overflow-wrap:anywhere] text-muted">{p.email}</span>
                        </th>
                        <td>
                          {!p.hub ? (
                            <span className="text-muted">No access</span>
                          ) : p.hub.disabled ? (
                            <span className="text-muted">Turned off</span>
                          ) : (
                            <>
                              {hubAccessSummary(p.hub.held)}
                              {meetings.length > 0 && <span className="block text-xs text-muted">{meetings.join(", ")}</span>}
                            </>
                          )}
                        </td>
                        <td>{appCell(p, "sunny")}</td>
                        <td>{appCell(p, "bubbles")}</td>
                        <td className="text-right!">
                          <Button onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                            Edit
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
      {editing && <PersonEditor key={editing === "new" ? "new" : editing.key} person={editing === "new" ? null : editing} data={data} save={save} resetPassword={resetPassword} onClose={() => setEditing(null)} />}
    </>
  );
}
