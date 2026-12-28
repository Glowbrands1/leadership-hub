import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_APPS, FIXTURE_HUB } from "@/lib/people/fixture";
import type { PeopleData } from "@/lib/people/data.server";
import type { SaveResult } from "@/lib/people/types";
import { PeopleScreen } from "./PeopleScreen";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => vi.clearAllMocks());

function setup(data: PeopleData = { hub: FIXTURE_HUB, apps: FIXTURE_APPS }, result: SaveResult = { lines: [{ app: "hub", ok: true, message: "Saved." }] }) {
  const save = vi.fn().mockResolvedValue(result);
  const resetPassword = vi.fn().mockResolvedValue({ lines: [{ app: "hub", ok: true, message: "Set." }], password: "abcd-efgh-jkmn-pqrs" });
  render(<PeopleScreen data={data} save={save} resetPassword={resetPassword} />);
  return { user: userEvent.setup(), save, resetPassword };
}
const dialog = () => within(screen.getByRole("dialog"));
const section = (name: string) => within(dialog().getByRole("region", { name }));

describe("People", () => {
  it("lists each person once with what they have in each app; people who are off are under Turned off", async () => {
    const { user } = setup();
    const dana = screen.getByRole("row", { name: /Dana District/ });
    expect(dana.textContent).toContain("Only their meetings");
    expect(dana.textContent).toContain("STC DM L10, Omaha NE SD L10");
    expect(dana.textContent).toContain("District Manager · North + 1");
    expect(screen.queryByRole("row", { name: /Gil Gone/ })).toBeNull();
    await user.selectOptions(screen.getByRole("combobox", { name: "Show" }), "off");
    expect(screen.getByRole("row", { name: /Gil Gone/ })).toBeTruthy();
  });

  it("sends only the app that changed", async () => {
    const { user, save } = setup();
    await user.click(screen.getByRole("button", { name: "Edit Dana District" }));
    await user.click(dialog().getByRole("button", { name: "Save" }));
    expect(dialog().getByRole("alert").textContent).toBe("Nothing has changed.");
    await user.selectOptions(section("Ask Sunny").getByLabelText("Ask Sunny district"), "dist-south");
    await user.click(dialog().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toEqual({
      name: "Dana District", email: "dana.district@example.com", hub: null, bubbles: null,
      sunny: { id: "s2", on: true, wasOff: false, role: "district_manager", scope: { level: "district", primaryAreaId: "dist-south", alsoCoversAreaIds: [] } },
    });
    await user.click(await dialog().findByRole("button", { name: "Done" }));
    expect(router.refresh).toHaveBeenCalled();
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
    await user.selectOptions(section("Ask Sunny").getByLabelText("Ask Sunny salon"), "loc-1");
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
    const { user } = setup({ hub: FIXTURE_HUB, apps: { ...FIXTURE_APPS, bubbles: { ok: false, message: "Ask Bubbles is not connected to this page yet." } } });
    expect(screen.getByText(/Ask Bubbles is not connected/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Edit Dana District" }));
    expect(dialog().queryByRole("checkbox", { name: "Ask Bubbles" })).toBeNull();
  });
});
