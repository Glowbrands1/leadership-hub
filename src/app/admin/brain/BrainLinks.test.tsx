import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ create: vi.fn(), revoke: vi.fn(), company: vi.fn() }));
vi.mock("./actions", () => ({ createBrainLinkAction: api.create, revokeBrainLinkAction: api.revoke, setBrainCompanyAction: api.company }));
import { Sidebar } from "@/components/Sidebar";
import type { BrainPerson } from "@/lib/brain/people";
import { BrainLinks } from "./BrainLinks";

const person = (id: string, change: Partial<BrainPerson> = {}): BrainPerson => ({
  id, userId: id, name: id, title: null, access: "L10 meetings", rooms: ["STC DM L10"], disabled: false, status: "none", liveKeyId: null,
  fill: { role: "manager", company: "stc", hubAccess: true, hubMemberName: id }, ...change,
});
const show = (people: BrainPerson[]) => render(<BrainLinks initial={people} connected notice={null} madeElsewhere={[]} />);

beforeEach(() => {
  api.create.mockReset().mockImplementation(async (id: string) => ({ ok: true, keyId: `k-${id}`, url: `https://b/mcp/${id}` }));
  api.revoke.mockReset().mockResolvedValue({ ok: true });
  api.company.mockReset().mockResolvedValue({ ok: true });
});

it("creates with the auto-filled values, shows the link once, and then offers Copy and Revoke", async () => {
  const user = userEvent.setup();
  show([person("Ada")]);
  await user.click(screen.getByRole("button", { name: "Create link for Ada" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create link" }));
  expect(api.create).toHaveBeenCalledWith("Ada", "manager", "stc");
  expect(screen.getByLabelText("Personal link")).toHaveValue("https://b/mcp/Ada");
  await user.click(screen.getByRole("button", { name: "Copy link" }));
  expect(await navigator.clipboard.readText()).toBe("https://b/mcp/Ada");
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.getByText("Active")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Copy link for Ada" })).toBeEnabled();
});

it("a link from an earlier visit cannot be copied; revoking it asks first", async () => {
  const user = userEvent.setup();
  show([person("Ada", { status: "active", liveKeyId: "k1" })]);
  expect(screen.getByRole("button", { name: "Copy link for Ada" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Revoke link for Ada" }));
  expect(api.revoke).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Revoke link" }));
  expect(api.revoke).toHaveBeenCalledWith("k1");
  expect(screen.getByText("Revoked")).toBeInTheDocument();
});

it("a disabled person shows as revoked, with a one-click revoke and no Create", async () => {
  const user = userEvent.setup();
  show([person("Gone", { disabled: true, status: "revoked", liveKeyId: "k1" })]);
  expect(screen.getByText("Revoked")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Revoke link for Gone" }));
  expect(api.revoke).toHaveBeenCalledWith("k1");
  expect(screen.queryByRole("button", { name: /link for Gone/ })).toBeNull();
});

it("bulk asks first, skips people with no brand unless one is chosen, and keeps going after a failure", async () => {
  const user = userEvent.setup();
  const noBrand = { role: "staff" as const, company: null, hubAccess: false, hubMemberName: "" };
  show([person("Ada"), person("Bo"), person("Cy", { fill: noBrand }), person("Di", { fill: noBrand }), person("Has", { status: "active", liveKeyId: "k" }), person("Off", { disabled: true })]);
  await user.click(screen.getByRole("button", { name: "Create links for everyone missing one (4)" }));
  expect(api.create).not.toHaveBeenCalled();
  await user.selectOptions(within(screen.getByRole("dialog")).getByLabelText("Company for Cy"), "bcs");
  api.create.mockResolvedValueOnce({ ok: false, message: "Nope." });
  await user.click(screen.getByRole("button", { name: "Create 3 links" }));
  expect(await screen.findByText("2 links created")).toBeInTheDocument();
  expect(api.create.mock.calls).toEqual([["Ada", "manager", "stc"], ["Bo", "manager", "stc"], ["Cy", "staff", "bcs"]]);
  expect(screen.getByRole("alert")).toHaveTextContent("Ada: Nope.");
  expect(screen.getByLabelText("Bo")).toHaveValue("https://b/mcp/Bo");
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
  show([person("Ada", { fill: { role: "staff", company: null, hubAccess: false, hubMemberName: "" } })]);
  const select = screen.getByLabelText("Company for Ada");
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
  await user.selectOptions(dialog.getByLabelText("Brain role"), "manager");
  await user.click(dialog.getByRole("button", { name: "Create link" }));
  expect(api.create).toHaveBeenCalledWith("Ada", "manager", "both");
});

it("a company cannot be changed again, nor a link made, until the last choice is saved", async () => {
  const user = userEvent.setup();
  let finish: (res: { ok: true }) => void;
  api.company.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  show([person("Ada")]);
  await user.selectOptions(screen.getByLabelText("Company for Ada"), "bcs");
  expect(screen.getByLabelText("Company for Ada")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Create link for Ada" })).toBeDisabled();
  finish!({ ok: true });
  expect(await screen.findByText("Ada is set to Buff City Soap.")).toBeInTheDocument();
  expect(screen.getByLabelText("Company for Ada")).toBeEnabled();
});
