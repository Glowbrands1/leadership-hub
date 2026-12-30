import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_APPS, FIXTURE_HUB, FIXTURE_SCORECARDS } from "@/lib/people/fixture";
import type { PeopleData } from "@/lib/people/data.server";
import type { SaveResult } from "@/lib/people/types";
import { PeopleScreen } from "./PeopleScreen";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => vi.clearAllMocks());

function setup(data: PeopleData = { hub: FIXTURE_HUB, apps: FIXTURE_APPS, scorecards: FIXTURE_SCORECARDS }, result: SaveResult = { lines: [{ app: "hub", ok: true, message: "Saved." }] }) {
  const save = vi.fn().mockResolvedValue(result);
  const resetPassword = vi.fn().mockResolvedValue({ lines: [{ app: "hub", ok: true, message: "Set." }], password: "abcd-efgh-jkmn-pqrs" });
  const changeDistrict = vi.fn().mockResolvedValue(result);
  const moveScorecard = vi.fn().mockResolvedValue(result);
  render(<PeopleScreen data={data} save={save} resetPassword={resetPassword} changeDistrict={changeDistrict} moveScorecard={moveScorecard} />);
  return { user: userEvent.setup(), save, resetPassword, changeDistrict, moveScorecard };
}
const dialog = () => within(screen.getByRole("dialog"));
const section = (name: string) => within(dialog().getByRole("region", { name }));

describe("People", () => {
  it("lists each person once with what they have in each app; people who are off are under No access", async () => {
    const { user } = setup();
    const dana = screen.getByRole("row", { name: /Dana District/ });
    expect(dana.textContent).toContain("Only their meetings");
    expect(dana.textContent).toContain("STC DM L10, Omaha NE SD L10");
    expect(dana.textContent).toContain("District Manager · North + 1");
    expect(screen.queryByRole("row", { name: /Gil Gone/ })).toBeNull();
    await user.selectOptions(screen.getByRole("combobox", { name: "Show" }), "off");
    expect(screen.getByRole("row", { name: /Gil Gone/ })).toBeTruthy();
  });

  it("opens on people who can use the Hub, Ask Sunny or Ask Bubbles; people with no access are out of sight but can be found (Pau, 30 Dec 2026)", async () => {
    // Pau: "can we remove people who dont have access they dont need to see it". A Hub login with no role opens nothing.
    const nora = { ...FIXTURE_HUB.people[2], id: "00000000-0000-4000-8000-000000000009", email: "nora.none@example.com", name: "Nora None", roles: [], held: [] };
    const { user } = setup({ hub: { ...FIXTURE_HUB, people: [...FIXTURE_HUB.people, nora] }, apps: FIXTURE_APPS, scorecards: FIXTURE_SCORECARDS });
    const row = (name: RegExp) => screen.queryByRole("row", { name });
    expect(row(/Dana District/)).toBeTruthy();
    // Then: "should be for sunny and bubble too". Stella uses only Ask Bubbles.
    expect(row(/Stella Store/)).toBeTruthy();
    expect(row(/Nora None/)).toBeNull();
    // A search says when the match has no access, so nobody is added twice.
    await user.type(screen.getByRole("searchbox", { name: "Search people" }), "nora");
    expect(row(/Nora None/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show no access" }));
    expect(row(/Nora None/)).toBeTruthy();
  });

  it("keeps QA's test logins out of every list but their own (Pau, 30 Dec 2026: 'canu remove')", async () => {
    const sunny = FIXTURE_APPS.sunny as Extract<PeopleData["apps"]["sunny"], { ok: true }>;
    const qa = { ...sunny.directory.users[0], id: "q1", email: "qa.sunny.sd1@example.com", displayName: "QA Test SD One" };
    const { user } = setup({ hub: FIXTURE_HUB, apps: { ...FIXTURE_APPS, sunny: { ok: true, directory: { ...sunny.directory, users: [...sunny.directory.users, qa] } } }, scorecards: FIXTURE_SCORECARDS });
    const row = () => screen.queryByRole("row", { name: /QA Test SD One/ });
    const show = screen.getByRole("combobox", { name: "Show" });
    for (const list of ["hub", "sunny", "bubbles", "all", "off"]) {
      await user.selectOptions(show, list);
      expect(row(), list).toBeNull();
    }
    await user.selectOptions(show, "test");
    expect(row()).toBeTruthy();
    expect(screen.getByText("1 person")).toBeTruthy();
  });

  it("sends only the app that changed", async () => {
    const { user, save } = setup();
    await user.click(screen.getByRole("button", { name: "Edit Dana District" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(dialog().getByRole("alert").textContent).toBe("Nothing has changed.");
    await user.click(section("Ask Sunny").getByRole("checkbox", { name: "North" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toEqual({
      name: "Dana District", email: "dana.district@example.com", hub: null, bubbles: null,
      sunny: { id: "s2", on: true, wasOff: false, role: "district_manager", scope: { level: "district", primaryAreaId: "dist-south", alsoCoversAreaIds: [] } },
    });
    await user.click(await dialog().findByRole("button", { name: "Done" }));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("gives someone several salons, or several stores, at once (Pau, 30 Dec 2026: 'can u add multiple locations pls and should sync')", async () => {
    const { user, save } = setup();
    await user.click(screen.getByRole("button", { name: "Edit Stella Store" }));
    const bubbles = section("Ask Bubbles");
    // The one they have is ticked, and the others are in plain sight.
    expect((bubbles.getByRole("checkbox", { name: "Sample store two" }) as HTMLInputElement).checked).toBe(true);
    await user.click(bubbles.getByRole("checkbox", { name: "Sample store one" }));
    // The main store stays what it was until it is changed.
    expect((bubbles.getByLabelText("Ask Bubbles main store") as HTMLSelectElement).value).toBe("loc-2");
    await user.click(dialog().getByRole("checkbox", { name: "Ask Sunny" }));
    const sunny = section("Ask Sunny");
    await user.selectOptions(sunny.getByLabelText("Ask Sunny covers"), "salon");
    await user.click(sunny.getByRole("checkbox", { name: "Sample salon one" }));
    await user.click(sunny.getByRole("checkbox", { name: "Sample salon two" }));
    await user.selectOptions(sunny.getByLabelText("Ask Sunny main salon"), "loc-2");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0]).toMatchObject({
      hub: null,
      sunny: { scope: { level: "salon", primaryAreaId: "loc-2", alsoCoversAreaIds: ["loc-1"] } },
      bubbles: { id: "b3", scope: { level: "location", primaryAreaId: "loc-2", alsoCoversAreaIds: ["loc-1"] } },
    });
  });

  it("keeps a single salon added to a district, and needs at least one district", async () => {
    const { user, save } = setup();
    await user.click(screen.getByRole("button", { name: "Edit Dana District" }));
    const sunny = section("Ask Sunny");
    await user.click(sunny.getByRole("checkbox", { name: "South" }));
    await user.click(sunny.getByText(/Add single salons outside those districts/));
    await user.click(sunny.getByRole("checkbox", { name: "Sample salon two" }));
    await user.click(sunny.getByRole("checkbox", { name: "North" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(dialog().getByRole("alert").textContent).toBe("Choose their area in Ask Sunny.");
    await user.click(sunny.getByRole("checkbox", { name: "South" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0].sunny.scope).toEqual({ level: "district", primaryAreaId: "dist-south", alsoCoversAreaIds: ["loc-2"] });
  });

  it("warns before a meeting turns a Salon Details person into someone with the whole Hub", async () => {
    const { user, save } = setup();
    await user.click(screen.getByRole("button", { name: "Edit Sol Salon" }));
    const hub = section("Leadership Hub");
    await user.selectOptions(hub.getByLabelText("Maintenance L10"), "attends");
    expect(hub.queryByText(/more than they open today/)).toBeNull();
    await user.selectOptions(hub.getByLabelText("STC DM L10"), "attends");
    expect(hub.getByText(/more than they open today/)).toBeTruthy();
    await user.selectOptions(hub.getByLabelText("STC DM L10"), "none");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0].hub).toMatchObject({ meetings: { maintenance: "attends" }, roles: ["salon_viewer"] });
  });

  it("adds someone: an app needs its area, and the temporary password is shown once", async () => {
    const { user, save } = setup(undefined, { lines: [{ app: "hub", ok: true, message: "Created." }, { app: "sunny", ok: false, message: "Ask Sunny refused." }], password: "abcd-efgh-jkmn-pqrs" });
    await user.click(screen.getByRole("button", { name: "Add person" }));
    await user.type(dialog().getByLabelText("Full name"), "New Person");
    await user.type(dialog().getByLabelText("Email"), "new@example.com");
    await user.click(dialog().getByRole("checkbox", { name: "Leadership Hub" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(dialog().getByRole("alert").textContent).toContain("at least one Hub role");
    await user.click(section("Leadership Hub").getByRole("checkbox", { name: /^Salon Details/ }));
    await user.click(dialog().getByRole("checkbox", { name: "Ask Sunny" }));
    await user.selectOptions(section("Ask Sunny").getByLabelText("Ask Sunny covers"), "salon");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(dialog().getByRole("alert").textContent).toBe("Choose their area in Ask Sunny.");
    await user.click(section("Ask Sunny").getByRole("checkbox", { name: "Sample salon one" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByTestId("temporary-password").textContent).toBe("abcd-efgh-jkmn-pqrs"));
    expect(dialog().getByRole("alert").textContent).toContain("Ask Sunny refused.");
    expect(save.mock.calls[0][0]).toMatchObject({ hub: { id: null, on: true, roles: ["salon_viewer"] }, sunny: { id: null, on: true, scope: { level: "salon", primaryAreaId: "loc-1" } }, bubbles: null });
  });

  it("turns someone off everywhere after asking; never yourself", async () => {
    const { user, save } = setup();
    await user.click(screen.getByRole("button", { name: "Edit Ada Admin" }));
    expect(dialog().queryByRole("button", { name: "Turn off everywhere" })).toBeNull();
    expect((dialog().getByRole("checkbox", { name: "Leadership Hub" }) as HTMLInputElement).disabled).toBe(true);
    await user.click(dialog().getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Edit Dana District" }));
    await user.click(dialog().getByRole("button", { name: "Turn off everywhere" }));
    expect(save).not.toHaveBeenCalled();
    await user.click(dialog().getByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0]).toMatchObject({ hub: { on: false }, sunny: { id: "s2", on: false }, bubbles: null });
  });

  it("says when an app is not connected, and leaves it out of the form", async () => {
    const { user } = setup({ hub: FIXTURE_HUB, scorecards: null, apps: { ...FIXTURE_APPS, bubbles: { ok: false, message: "Ask Bubbles is not connected to this page yet." } } });
    expect(screen.getByText(/Ask Bubbles is not connected/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Edit Dana District" }));
    expect(dialog().queryByRole("checkbox", { name: "Ask Bubbles" })).toBeNull();
  });
});

describe("Districts: update districts on our own for reporting", () => {
  const area = (name: string) => within(screen.getByRole("region", { name }));

  it("moves a salon from the first of next month, and cancels only what has not started", async () => {
    const { user, changeDistrict } = setup();
    await user.click(screen.getByRole("button", { name: "Districts" }));
    const sunny = area("Ask Sunny districts");
    expect(sunny.getByRole("row", { name: /^North/ }).textContent).toContain("Dana District");
    await user.click(sunny.getByRole("button", { name: "Move salons to North" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(dialog().getByRole("alert").textContent).toBe("Choose at least one salon.");
    await user.click(dialog().getByRole("checkbox", { name: /Sample salon two/ }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(changeDistrict).toHaveBeenCalledWith("sunny", { action: "district_move", locationIds: ["loc-2"], district: "North", effective: "2027-02-01", managerId: null }));
    await user.click(await dialog().findByRole("button", { name: "Done" }));
    expect(router.refresh).toHaveBeenCalled();

    expect(sunny.getAllByRole("button", { name: /^Cancel:/ })).toHaveLength(1);
    await user.click(sunny.getByRole("button", { name: "Cancel: Sample salon two moves from South to North." }));
    await user.click(dialog().getByRole("button", { name: "Cancel the change" }));
    await waitFor(() => expect(changeDistrict).toHaveBeenLastCalledWith("sunny", { action: "district_cancel", id: "00000000-0000-4000-8000-0000000000c1" }));
  });

  it("makes a new district in Ask Bubbles, changes who runs one, and shows what the app refuses", async () => {
    const { user, changeDistrict } = setup(undefined, { lines: [{ app: "bubbles", ok: false, message: "Choose a first day from the start of this month." }] });
    await user.click(screen.getByRole("button", { name: "Districts" }));
    await user.click(area("Ask Bubbles districts").getByRole("button", { name: "New district" }));
    await user.type(dialog().getByLabelText("District name"), "East");
    await user.selectOptions(dialog().getByLabelText("Who runs it"), "Stella Store");
    await user.click(dialog().getByRole("checkbox", { name: /Sample store one/ }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect((await dialog().findByRole("alert")).textContent).toContain("Choose a first day");
    expect(changeDistrict).toHaveBeenCalledWith("bubbles", { action: "district_move", locationIds: ["loc-1"], district: "East", effective: "2027-02-01", managerId: "b3" });
    await user.click(dialog().getByRole("button", { name: "Back" }));
    await user.click(area("Ask Sunny districts").getByRole("button", { name: "Change who runs North" }));
    await user.selectOptions(dialog().getByLabelText("Who runs it"), "");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(changeDistrict).toHaveBeenLastCalledWith("sunny", { action: "district_manager", district: "North", managerId: null, effective: "2027-02-01" }));
  });

  it("moves a salon's scorecard rows to another SD L10", async () => {
    const { user, moveScorecard } = setup();
    await user.click(screen.getByRole("button", { name: "Districts" }));
    await user.click(screen.getByRole("button", { name: "Move Sample One's scorecard rows" }));
    await user.selectOptions(dialog().getByLabelText("Move to"), "stc-sd-two");
    await user.type(dialog().getByLabelText("Owner of the rows"), "Dana District");
    await user.click(dialog().getByRole("button", { name: "Move" }));
    await waitFor(() => expect(moveScorecard).toHaveBeenCalledWith("stc-sd-one", "stc-sd-two", "Sample One", "Dana District"));
  });

  it("says when an app's districts are not set up, and offers nothing there", async () => {
    const bubbles = FIXTURE_APPS.bubbles;
    const { user } = setup({ hub: FIXTURE_HUB, scorecards: null, apps: { ...FIXTURE_APPS, bubbles: bubbles.ok ? { ok: true, directory: { ...bubbles.directory, districts: null } } : bubbles } });
    await user.click(screen.getByRole("button", { name: "Districts" }));
    expect(area("Ask Bubbles districts").getByText(/not set up in Ask Bubbles yet/)).toBeTruthy();
    expect(area("Ask Bubbles districts").queryByRole("button")).toBeNull();
    expect(screen.queryByRole("region", { name: "SD L10 scorecards" })).toBeNull();
  });
});

describe("override what is not right in Woven", () => {
  it("shows that a role was set here, and lets Woven update it again only when asked", async () => {
    const { user, save } = setup();
    await user.click(screen.getByRole("button", { name: "Edit Dana District" }));
    await user.click(section("Ask Sunny").getByRole("checkbox", { name: /Let Woven update their role and area again/ }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0].sunny).toMatchObject({ id: "s2", followWoven: true });
  });
});
