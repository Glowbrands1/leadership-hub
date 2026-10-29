import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";
import type { SalonDataset } from "@/lib/salon/types";

const updateSalon = vi.fn();
vi.mock("./actions", () => ({
  updateHvacUnit: vi.fn(),
  updateSalon: (...a: unknown[]) => updateSalon(...a),
  addHvacUnit: vi.fn(),
  removeHvacUnit: vi.fn(),
  restoreValue: vi.fn(),
  revertToSource: vi.fn(),
  restoreRecord: vi.fn(),
  getHistory: vi.fn(async () => ({ ok: true, data: { entries: [], source: null } })),
  getRemovedRecords: vi.fn(async () => ({ ok: true, data: [] })),
}));

const { SalonDetailsApp } = await import("./SalonDetailsApp");

const EDITOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function data(edited = false): SalonDataset {
  const d = makeFixture();
  d.meta = {
    salons: {
      "KS-TST": edited
        ? { version: 3, origin: "manual", updated_by: EDITOR, updated_at: "2026-10-30T15:00:00Z" }
        : { version: 1, origin: "import", updated_by: null, updated_at: null },
    },
  } as unknown as SalonDataset["meta"];
  return d;
}

async function open(props: { canEdit?: boolean; edited?: boolean; names?: Record<string, string> }) {
  const user = userEvent.setup();
  render(<SalonDetailsApp data={data(props.edited)} today={TODAY} canEdit={props.canEdit} names={props.names} />);
  await user.selectOptions(document.getElementById("stc-salon-select") as HTMLSelectElement, "KS-TST");
  return user;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  updateSalon.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("salon header and TV editing", () => {
  it("viewers get no toggle, no pencils and no editor card", async () => {
    await open({ canEdit: false });
    expect(screen.queryByTestId("edit-toggle")).toBeNull();
    expect(screen.queryByTestId("salon-KS-TST-editor")).toBeNull();
    expect(document.querySelector('[data-testid$="-edit"]')).toBeNull();
  });

  it("the toggle is on every salon tab and on the portfolio for editors", async () => {
    const user = await open({ canEdit: true });
    expect(screen.getByTestId("edit-toggle")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "HVAC" }));
    expect(screen.getAllByTestId("edit-toggle")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Portfolio · 2 salons" }));
    expect(screen.getAllByTestId("edit-toggle")).toHaveLength(1);
  });

  it("saves a TV size with the salon code and current version", async () => {
    updateSalon.mockResolvedValue({ ok: true, version: 2 });
    const user = await open({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId("salon-KS-TST-tvLobby-edit"));
    await user.type(screen.getByTestId("salon-KS-TST-tvLobby-input"), ' 65" ');
    await user.click(screen.getByTestId("salon-KS-TST-tvLobby-save"));
    await waitFor(() => expect(screen.queryByTestId("salon-KS-TST-tvLobby-input")).toBeNull());
    expect(updateSalon).toHaveBeenCalledWith({ code: "KS-TST", expectedVersion: 1, changes: { tv_lobby: '65"' } });
  });

  it("refuses a TV size without the inch mark in the browser, with the database's words", async () => {
    const user = await open({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId("salon-KS-TST-tvCounter-edit"));
    const input = screen.getByTestId("salon-KS-TST-tvCounter-input");
    await user.clear(input);
    await user.type(input, "55");
    await user.click(screen.getByTestId("salon-KS-TST-tvCounter-save"));
    expect(screen.getByTestId("edit-error")).toHaveTextContent('tv_counter must be a size like 55" or blank');
    expect(updateSalon).not.toHaveBeenCalled();
  });

  it("shows the conflict message and keeps the draft", async () => {
    updateSalon.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const user = await open({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId("salon-KS-TST-phone-edit"));
    const input = screen.getByTestId("salon-KS-TST-phone-input");
    await user.clear(input);
    await user.type(input, "402-555-0100");
    await user.click(screen.getByTestId("salon-KS-TST-phone-save"));
    expect(await screen.findByTestId("conflict-message")).toHaveTextContent("Someone else changed this. Review and retry.");
    expect(input).toHaveValue("402-555-0100");
  });

  it("a failed call after the session ended says to sign in (the proxy redirects the page request)", async () => {
    updateSalon.mockRejectedValue(new Error("unexpected response"));
    vi.stubGlobal("fetch", vi.fn(async () => ({ type: "opaqueredirect", status: 0 })));
    const user = await open({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId("salon-KS-TST-address-edit"));
    await user.type(screen.getByTestId("salon-KS-TST-address-input"), "x");
    await user.click(screen.getByTestId("salon-KS-TST-address-save"));
    const err = await screen.findByTestId("edit-error");
    expect(err).toHaveAttribute("data-kind", "signin");
    expect(err).toHaveTextContent("Your session has expired. Sign in again, then retry.");
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ method: "HEAD", redirect: "manual" }));
  });

  it("a failed call with the page still reachable is a retry message", async () => {
    updateSalon.mockRejectedValue(new Error("network"));
    vi.stubGlobal("fetch", vi.fn(async () => ({ type: "basic", status: 200 })));
    const user = await open({ canEdit: true });
    await user.click(screen.getByTestId("edit-toggle"));
    await user.click(screen.getByTestId("salon-KS-TST-address-edit"));
    await user.type(screen.getByTestId("salon-KS-TST-address-input"), "x");
    await user.click(screen.getByTestId("salon-KS-TST-address-save"));
    const err = await screen.findByTestId("edit-error");
    expect(err).toHaveAttribute("data-kind", "unavailable");
    expect(err).not.toHaveTextContent(/no access/i);
  });

  it("everyone sees who last edited the salon; an unedited salon shows nothing extra", async () => {
    await open({ canEdit: false, edited: true, names: { [EDITOR]: "Edie Editor" } });
    expect(screen.getByTestId("last-edited-by")).toHaveTextContent("Last edited by Edie Editor · Oct 30, 2026");
  });

  it("an unedited salon has no last-edited line", async () => {
    await open({ canEdit: false });
    expect(screen.queryByTestId("last-edited-by")).toBeNull();
  });
});
