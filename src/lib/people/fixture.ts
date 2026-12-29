import type { AppDirectory, AppId, AppResult, HubPeople, SdScorecard } from "./types";

/** Synthetic people for browser checks (MEETINGS_DATA_SOURCE=fixture; never production). Nobody here is real. */
export const FIXTURE_HUB: HubPeople = {
  me: "00000000-0000-4000-8000-000000000001",
  roles: ["ai_training_editor", "hub_admin", "notes_watch_all", "reporting_viewer", "salon_editor", "salon_viewer"],
  meetings: [
    { key: "leadership", name: "Leadership L10", role: "meeting_leadership" },
    { key: "maintenance", name: "Maintenance L10", role: "meeting_maintenance" },
    { key: "stc-dm", name: "STC DM L10", role: "meeting_stc_dm" },
    { key: "stc-sd-two", name: "Omaha NE SD L10", role: "meeting_stc_sd_two" },
  ],
  people: [
    { id: "00000000-0000-4000-8000-000000000001", email: "ada.admin@example.com", name: "Ada Admin", emails: ["ada@other.example"], disabled: false, signedIn: true, roles: ["hub_admin"], held: ["hub_admin"], meetings: { leadership: "attends" } },
    { id: "00000000-0000-4000-8000-000000000002", email: "dana.district@example.com", name: "Dana District", emails: [], disabled: false, signedIn: true, roles: [], held: ["meeting_stc_dm", "meeting_stc_sd_two"], meetings: { "stc-dm": "attends", "stc-sd-two": "attends" } },
    { id: "00000000-0000-4000-8000-000000000003", email: "sol.salon@example.com", name: "Sol Salon", emails: [], disabled: false, signedIn: false, roles: ["salon_viewer"], held: ["salon_viewer"], meetings: {} },
    { id: "00000000-0000-4000-8000-000000000004", email: "gil.gone@example.com", name: "Gil Gone", emails: [], disabled: true, signedIn: true, roles: [], held: [], meetings: {} },
  ],
};

const GLOBAL = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const directory = (app: string, unit: string, level: string): AppDirectory => ({
  app,
  actorId: "a1",
  roles: [
    { value: "employee", label: "Employee" },
    { value: "district_manager", label: "District Manager" },
    { value: "admin", label: "Admin" },
  ],
  levels: [
    { value: "global", label: `All ${unit}s` },
    { value: "district", label: "District" },
    { value: level, label: unit === "salon" ? "Salon" : "Store" },
  ],
  areas: [
    { id: "dist-north", name: "North", level: "district" },
    { id: "dist-south", name: "South", level: "district" },
    { id: "loc-1", name: `Sample ${unit} one`, level },
    { id: "loc-2", name: `Sample ${unit} two`, level },
  ],
  users: [{ id: "a1", email: "ada.admin@example.com", displayName: "Ada Admin", role: "admin", status: "active", scope: GLOBAL }],
  districts: { today: "2027-01-12", earliest: "2027-01-01", districts: [{ name: "North", manager: "Dana District", locationIds: ["loc-1"] }, { name: "South", manager: null, locationIds: ["loc-2"] }], unassigned: [], changes: [] },
});
const sunny = directory("Ask Sunny", "salon", "salon");
sunny.users.push(
  { id: "s2", email: "dana.district@example.com", displayName: "Dana District", role: "district_manager", status: "active", scope: { level: "district", primaryAreaId: "dist-north", alsoCoversAreaIds: ["dist-south"] }, held: true },
  { id: "s4", email: "gil.gone@example.com", displayName: "Gil Gone", role: "employee", status: "disabled", scope: { level: "salon", primaryAreaId: "loc-1", alsoCoversAreaIds: [] } },
);
sunny.districts!.changes.push(
  { id: "00000000-0000-4000-8000-0000000000c1", kind: "move", locationId: "loc-2", from: "South", to: "North", manager: null, effective: "2027-02-01", by: "ada.admin@example.com", started: false },
  { id: "00000000-0000-4000-8000-0000000000c2", kind: "manager", locationId: null, from: null, to: "North", manager: "Dana District", effective: "2027-01-01", by: "ada.admin@example.com", started: true },
);
const bubbles = directory("Ask Bubbles", "store", "location");
bubbles.users.push({ id: "b3", email: "stella.store@example.com", displayName: "Stella Store", role: "employee", status: "invited", scope: { level: "location", primaryAreaId: "loc-2", alsoCoversAreaIds: [] } });
Object.assign(bubbles.districts!, { districts: [], unassigned: ["loc-1", "loc-2"] });
export const FIXTURE_APPS: Record<AppId, AppResult> = { sunny: { ok: true, directory: sunny }, bubbles: { ok: true, directory: bubbles } };

export const FIXTURE_SCORECARDS: SdScorecard[] = [
  { key: "stc-sd-one", name: "NE Central SD L10", salons: ["Sample One"] },
  { key: "stc-sd-two", name: "Omaha NE SD L10", salons: ["Sample Two"] },
];
