import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ create: vi.fn(), revoke: vi.fn(), company: vi.fn(), update: vi.fn(), builtIn: vi.fn() }));
vi.mock("./actions", () => ({ createBrainLinkAction: api.create, revokeBrainLinkAction: api.revoke, setBrainCompanyAction: api.company, updateBrainLinkPermissionsAction: api.update, setBuiltInConfidentialAction: api.builtIn }));
import { Sidebar } from "@/components/Sidebar";
import type { Access, BrainAutofill, Catalog } from "@/lib/brain/autofill";
import type { BrainPerson } from "@/lib/brain/people";
import { BrainLinks } from "./BrainLinks";
import type { BuiltInKey } from "./BuiltInKeys";

const DEPARTMENTS = ["Leadership", "People-HR", "Ops-Sun-Tan-City", "Ops-Buff-City-Soap", "SOPs", "Training-AI"];
const access: Access = { role: "staff", company: "stc", departments: ["Ops-Sun-Tan-City", "SOPs", "Training-AI"], writes: [], stores: ["0309"], hub: true, confidential: false };
const fill = (id: string, change: Partial<BrainAutofill> = {}): BrainAutofill => ({ ...access, kind: "store", home: "Ops-Sun-Tan-City", hubMemberName: id, assigned: ["0309"], ...change });
const person = (id: string, change: Partial<BrainPerson> = {}): BrainPerson => ({
  id, userId: id, createId: id, name: id, title: null, access: "L10 meetings", rooms: ["STC DM L10"], disabled: false, status: "none", liveKeyId: null, current: null, fill: fill(id), ...change,
});
const active: Partial<BrainPerson> = { status: "active", liveKeyId: "k1", current: access };
const show = (people: BrainPerson[], departments = DEPARTMENTS, builtIn: BuiltInKey[] = []) => render(<BrainLinks initial={people} connected catalog={{ departments, private: [], rooms: {} }} builtIn={builtIn} notice={null} madeElsewhere={[]} />);
const row = (name: string) => within(screen.getByRole("rowheader", { name }).closest("tr")!);

beforeEach(() => {
  api.create.mockReset().mockImplementation(async (id: string, given: Access) => ({ ok: true, keyId: `k-${id}`, url: `https://b/mcp/${id}`, access: given }));
  api.revoke.mockReset().mockResolvedValue({ ok: true });
  api.update.mockReset().mockImplementation(async (_: string, given: Access) => ({ ok: true, access: given }));
  api.company.mockReset().mockResolvedValue({ ok: true });
});

it("creates with the auto-filled values, shows the link once, and then offers Copy and Revoke", async () => {
  const user = userEvent.setup();
  show([person("Ada")]);
  await user.click(screen.getByRole("button", { name: "Create link for Ada" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create link" }));
  expect(api.create).toHaveBeenCalledWith("Ada", access);
  expect(screen.getByText("Shown once. Paste into Claude: Settings > Connectors > Add custom connector, no authentication.")).toBeInTheDocument();
  expect(screen.getByLabelText("Personal link")).toHaveValue("https://b/mcp/Ada");
  await user.click(screen.getByRole("button", { name: "Copy link" }));
  expect(await navigator.clipboard.readText()).toBe("https://b/mcp/Ada");
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByText("Active")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Copy link for Ada" })).toBeEnabled();
});

it("a link from an earlier visit cannot be copied; revoking it asks first", async () => {
  const user = userEvent.setup();
  show([person("Ada", active)]);
  expect(screen.queryByRole("button", { name: "Copy link for Ada" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Revoke link for Ada" }));
  expect(api.revoke).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Revoke link" }));
  expect(api.revoke).toHaveBeenCalledWith("k1");
  expect(screen.getByText("Revoked")).toBeInTheDocument();
});

it("a person without access is listed only while their link still works, to be revoked in one click", async () => {
  const user = userEvent.setup();
  show([person("Gone", { disabled: true, status: "revoked", liveKeyId: "k1" }), person("Left", { disabled: true, status: "revoked" })]);
  expect(screen.queryByText("Left")).toBeNull();
  expect(screen.getByText("Should revoke")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Revoke link for Gone" }));
  expect(api.revoke).toHaveBeenCalledWith("k1");
  expect(screen.queryByRole("rowheader", { name: "Gone" })).toBeNull();
  expect(screen.getByText("Gone's link is revoked.")).toBeInTheDocument();
});

it("bulk lists who gets which level first, skips anyone who needs a brand, and keeps going after a failure", async () => {
  const user = userEvent.setup();
  const noBrand = fill("", { company: null });
  show([person("Ada"), person("Bo", { fill: fill("Bo", { role: "manager" }) }), person("Cy", { fill: noBrand }), person("Has", active), person("Off", { disabled: true })]);
  expect(row("Cy").getByText("Needs brand")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Create links for everyone missing one (3)" }));
  expect(api.create).not.toHaveBeenCalled();
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("region", { name: "Manager" })).toHaveTextContent("Bo");
  expect(dialog.getByRole("region", { name: "Staff" })).toHaveTextContent("Ada");
  expect(dialog.getByText(/Skipped, needs a brand/).closest("p")).toHaveTextContent("Cy");
  api.create.mockResolvedValueOnce({ ok: false, message: "Nope." });
  await user.click(screen.getByRole("button", { name: "Create 2 links" }));
  expect(await screen.findByText("1 link created")).toBeInTheDocument();
  expect(api.create.mock.calls).toEqual([["Ada", access], ["Bo", { ...access, role: "manager" }]]);
  expect(screen.getByRole("alert")).toHaveTextContent("Ada: Nope.");
  expect(screen.getByLabelText("Bo")).toHaveValue("https://b/mcp/Bo");
});

it("edit access changes the working link: level, departments, rooms; Confidential is only for leadership and HR", async () => {
  const user = userEvent.setup();
  show([person("Ada", active)]);
  await user.click(screen.getByRole("button", { name: "Edit access for Ada" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.queryByLabelText("Confidential")).toBeNull();
  await user.selectOptions(dialog.getByLabelText("Access level"), "leadership");
  await user.click(dialog.getByLabelText("Confidential"));
  await user.selectOptions(dialog.getByLabelText("Access level"), "staff");
  expect(dialog.queryByLabelText("Confidential")).toBeNull();
  await user.click(dialog.getByLabelText("Training AI: can read"));
  await user.click(dialog.getByLabelText("L10 rooms"));
  await user.click(dialog.getByRole("button", { name: "Save access" }));
  expect(api.update).toHaveBeenCalledWith("k1", { ...access, departments: ["Ops-Sun-Tan-City", "SOPs"], hub: false });
  expect(await screen.findByText("Saved. The change is live in Claude and ChatGPT.")).toBeInTheDocument();
  expect(row("Ada").getByText("Ops Sun Tan City, SOPs")).toBeInTheDocument();
});

it("groups by department and filters by department, brand and access level", async () => {
  const user = userEvent.setup();
  show([
    person("Ada"),
    person("Hal", { fill: fill("Hal", { role: "manager", kind: "hr", home: "People-HR", company: null, confidential: true }) }),
    person("Kim", { ...active, current: { ...access, role: "manager", company: "bcs" } }),
  ]);
  expect(screen.getByRole("rowheader", { name: "People & HR (1)" })).toBeInTheDocument();
  expect(screen.getByRole("rowheader", { name: "Ops Sun Tan City (2)" })).toBeInTheDocument();
  const names = () => ["Ada", "Hal", "Kim"].filter((n) => screen.queryByRole("rowheader", { name: n }));
  await user.selectOptions(screen.getByLabelText("Filter by department"), "People-HR");
  expect(names()).toEqual(["Hal"]);
  await user.selectOptions(screen.getByLabelText("Filter by department"), "");
  await user.selectOptions(screen.getByLabelText("Filter by access level"), "manager");
  expect(names()).toEqual(["Hal", "Kim"]);
  await user.selectOptions(screen.getByLabelText("Filter by brand"), "bcs");
  expect(names()).toEqual(["Kim"]);
  await user.selectOptions(screen.getByLabelText("Filter by brand"), "none");
  expect(names()).toEqual(["Hal"]);
});

it("without the brain's departments no access can be given, but a link can be revoked", () => {
  show([person("Ada"), person("Kim", active)], []);
  expect(screen.getByRole("button", { name: "Create link for Ada" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Edit access for Kim" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Revoke link for Kim" })).toBeEnabled();
});

it("the nav item is shown only to those allowed, in any menu", () => {
  const { unmount } = render(<Sidebar />);
  expect(screen.queryByRole("link", { name: "Company Brain" })).toBeNull();
  unmount();
  render(<Sidebar mode="managers" showBrain />);
  expect(screen.getByRole("link", { name: "Company Brain" })).toHaveAttribute("href", "/admin/brain");
});

it("sets a person's company in the table, and puts it back if saving fails", async () => {
  const user = userEvent.setup();
  show([person("Ada", { fill: fill("Ada", { company: null }) })]);
  const select = screen.getByLabelText("Brand for Ada");
  expect(select).toHaveDisplayValue("Not set");
  await user.selectOptions(select, "both");
  expect(api.company).toHaveBeenCalledWith("Ada", "both");
  expect(await screen.findByText("Ada is set to Both companies.")).toBeInTheDocument();
  api.company.mockResolvedValueOnce({ ok: false, message: "Nope." });
  await user.selectOptions(select, "bcs");
  expect(await screen.findByRole("alert")).toHaveTextContent("Ada: Nope.");
  expect(select).toHaveValue("both");
  // A Staff link covers one company, so it has to be chosen; a Manager's may be both.
  await user.click(screen.getByRole("button", { name: "Create link for Ada" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByRole("button", { name: "Create link" })).toBeDisabled();
  await user.selectOptions(dialog.getByLabelText("Access level"), "manager");
  await user.click(dialog.getByRole("button", { name: "Create link" }));
  expect(api.create).toHaveBeenCalledWith("Ada", expect.objectContaining({ role: "manager", company: "both" }));
});

it("a company cannot be changed again, nor a link made, until the last choice is saved", async () => {
  const user = userEvent.setup();
  let finish: (res: { ok: true }) => void;
  api.company.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  show([person("Ada")]);
  await user.selectOptions(screen.getByLabelText("Brand for Ada"), "bcs");
  expect(screen.getByLabelText("Brand for Ada")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Create link for Ada" })).toBeDisabled();
  finish!({ ok: true });
  expect(await screen.findByText("Ada is set to Buff City Soap.")).toBeInTheDocument();
  expect(screen.getByLabelText("Brand for Ada")).toBeEnabled();
});

it("built-in keys are read-only but for the confidential flag, which stays as it was if saving fails", async () => {
  const user = userEvent.setup();
  api.builtIn.mockReset().mockResolvedValueOnce({ ok: false, message: "Nope." }).mockResolvedValue({ ok: true });
  show([person("Ada")], DEPARTMENTS, [{ id: "env_demo", name: "Demo", access: { ...access, role: "staff" } }]);
  expect(screen.queryByRole("button", { name: /for Demo/ })).toBeNull();
  const flag = screen.getByLabelText("Confidential notes for Demo");
  await user.click(flag);
  expect(await screen.findByText("Nope.")).toBeInTheDocument();
  expect(flag).not.toBeChecked();
  await user.click(flag);
  expect(api.builtIn).toHaveBeenLastCalledWith("env_demo", true);
  expect(flag).toBeChecked();
});

/** Opens Edit access for someone, runs the ticks and saves; returns what was sent. */
async function editing(p: BrainPerson, steps: (dialog: ReturnType<typeof within>, user: ReturnType<typeof userEvent.setup>) => Promise<unknown>, catalog?: Partial<Catalog>) {
  const user = userEvent.setup();
  render(<BrainLinks initial={[p]} connected catalog={{ departments: [...DEPARTMENTS, "Finance-Accounting"], private: [], rooms: {}, ...catalog }} builtIn={[]} notice={null} madeElsewhere={[]} />);
  await user.click(screen.getByRole("button", { name: `Edit access for ${p.name}` }));
  const dialog = within(screen.getByRole("dialog"));
  await steps(dialog, user);
  await user.click(dialog.getByRole("button", { name: "Save access" }));
  return api.update.mock.calls.at(-1)?.[1] as Access;
}

it("ticking a department adds it, unticking takes it away; adding notes brings reading along, and goes with it", async () => {
  const ada = person("Ada", active);
  const sent = await editing(ada, async (dialog, user) => {
    expect(dialog.getByLabelText("SOPs: can read")).toBeChecked();
    expect(dialog.getByLabelText("SOPs: can add notes")).not.toBeChecked();
    await user.click(dialog.getByLabelText("Finance Accounting: can add notes"));
    await user.click(dialog.getByLabelText("SOPs: can add notes"));
    await user.click(dialog.getByLabelText("SOPs: can read"));
  });
  expect(sent).toEqual({ ...access, departments: ["Ops-Sun-Tan-City", "Training-AI", "Finance-Accounting"], writes: ["Finance-Accounting"] });
});

it.each([[false, true], [true, false]])("Confidential from %s to %s, for leadership", async (from, to) => {
  const lead: Access = { ...access, role: "leadership", company: "both", departments: DEPARTMENTS, writes: DEPARTMENTS, stores: [], confidential: from };
  const sent = await editing(person("Lee", { ...active, current: lead }), (dialog, user) => user.click(dialog.getByLabelText("Confidential")));
  expect(sent).toEqual({ ...lead, confidential: to });
});

it("a store leader's link that shows every store says so, and needs a store before it can be saved", async () => {
  const sent = await editing(person("Ada", { ...active, current: { ...access, stores: [] } }), async (dialog, user) => {
    expect(row("Ada").getByText("Sees all stores")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Save access" })).toBeDisabled();
    await user.click(dialog.getByLabelText("Kearney"));
  });
  expect(sent.stores).toEqual(["0309"]);
});

it("another brand brings that brand's stores, and a DM has every store", async () => {
  const ada = person("Ada", { ...active, fill: fill("Ada", { assigned: ["0309", "66"] }) });
  const sent = await editing(ada, async (dialog, user) => {
    await user.selectOptions(dialog.getByLabelText("Brand"), "bcs");
    expect(dialog.getByLabelText("Kearney")).toBeChecked();
    await user.click(dialog.getByLabelText("Bellevue"));
  });
  expect(sent).toMatchObject({ company: "bcs", stores: ["67", "66"] });
});

it("a DM's link is sent no stores", async () => {
  const user = userEvent.setup();
  show([person("Dee", { fill: fill("Dee", { kind: "dm", role: "manager", stores: [] }) })]);
  await user.click(screen.getByRole("button", { name: "Create link for Dee" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.queryByLabelText("Kearney")).toBeNull();
  await user.click(dialog.getByRole("button", { name: "Create link" }));
  expect(api.create).toHaveBeenCalledWith("Dee", expect.objectContaining({ role: "manager", stores: [] }));
});

it("bulk skips store leaders without a store", async () => {
  const user = userEvent.setup();
  show([person("Ada"), person("Sol", { fill: fill("Sol", { stores: [], assigned: [] }) })]);
  expect(row("Sol").getByText("Needs store")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Create links for everyone missing one (2)" }));
  expect(screen.getByText(/^Skipped/).closest("p")).toHaveTextContent("Sol");
  await user.click(screen.getByRole("button", { name: "Create 1 link" }));
  expect(await screen.findByText("1 link created")).toBeInTheDocument();
  expect(api.create.mock.calls.map(([id]) => id)).toEqual(["Ada"]);
});

it("a leader's private folder is offered only to them, or where a link already has it", async () => {
  await editing(person("Ada", { ...active, current: { ...access, departments: ["SOPs", "Maddie"] } }), async (dialog) => {
    expect(dialog.getByLabelText("Maddie: can read")).toBeChecked();
    expect(dialog.queryByLabelText("Curt: can read")).toBeNull();
  }, { departments: ["SOPs", "Curt", "Maddie"], private: ["Curt", "Maddie"] });
});
