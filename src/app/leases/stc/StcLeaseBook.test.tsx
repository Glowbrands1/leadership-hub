import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";
import type { SalonDataset } from "@/lib/salon/types";

const nav = vi.hoisted(() => ({ push: vi.fn(), params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/leases/stc",
  useRouter: () => ({ replace: vi.fn(), push: nav.push }),
  useSearchParams: () => nav.params,
}));

const { StcLeaseBook } = await import("./StcLeaseBook");

function setup(data: SalonDataset = makeFixture(), opts: { sample?: boolean } = {}) {
  const user = userEvent.setup();
  render(<StcLeaseBook data={data} today={TODAY} sample={opts.sample ?? false} canEdit={false} isAdmin={false} filesEnabled={false} names={{}} />);
  return user;
}
const panel = () => screen.getByRole("tabpanel");

beforeEach(() => {
  window.history.replaceState(null, "", "/leases/stc");
  nav.push.mockReset();
  for (const k of [...nav.params.keys()]) nav.params.delete(k);
});

describe("STC Lease Book", () => {
  it("is set up like the BCS Lease Book: summary figures and the same five-section layout", () => {
    setup();
    expect(screen.getByRole("region", { name: "STC Lease Book" })).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Overview", "HVAC & CAM terms", "Actions & billbacks", "Store files", "Lease documents"]);
    expect(screen.getByTestId("stc-salons")).toHaveTextContent("1"); // only Testville has a lease in the fixture
    expect(screen.getByTestId("stc-expiring")).toHaveTextContent("1"); // Jun 30, 2027 is 251 days out
    expect(screen.getByTestId("stc-due")).toHaveTextContent("1"); // notice Nov 1, 2026
    expect(screen.getByTestId("stc-no-option")).toHaveTextContent("1"); // "None. All options used."
  });

  it("Overview: the lease portfolio, renewal calendar and term runway, with the portfolio-wide lease note", () => {
    setup();
    const table = within(panel()).getByRole("table", { name: "STC leases" });
    const row = within(table).getByRole("row", { name: /Testville/ });
    expect(row).toHaveTextContent("Demo Landlord LLC");
    expect(row).toHaveTextContent("Jun 30, 2027");
    expect(row).toHaveTextContent("Nov 1, 2026");
    expect(row).toHaveTextContent("10 days");
    expect(within(row).getByText("Notice soon")).toBeInTheDocument();
    expect(within(row).getByText("WATCH")).toBeInTheDocument();
    expect(within(screen.getByTestId("stc-calendar")).getByRole("button", { name: /Testville/ })).toHaveTextContent("Notice deadline");
    expect(within(panel()).getByRole("img", { name: "Lease term runway for 1 salons" })).toBeInTheDocument();
    expect(within(panel()).getByText(/Demo portfolio lease note/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Overview: lists the Buff City Soap leases from the BCS Lease Book, each opening that store's file there", async () => {
    const { LEASE_BOOK } = await import("@/lib/data/lease-book");
    const user = userEvent.setup();
    render(<StcLeaseBook data={makeFixture()} today={TODAY} sample={false} canEdit={false} isAdmin={false} filesEnabled={false} names={{}} bcsBook={LEASE_BOOK} />);
    const table = within(panel()).getByRole("table", { name: "BCS leases" });
    expect(within(table).getAllByRole("row")).toHaveLength(1 + LEASE_BOOK.order.length);
    const sioux = within(table).getByRole("row", { name: /Sioux Falls \(Empire\)/ });
    expect(sioux).toHaveTextContent("Jan 31, 2032");
    expect(within(sioux).getByRole("link")).toHaveAttribute("href", "/leases/bcs?store=empire");
    await user.click(within(table).getByRole("row", { name: /Omaha Dodge/ }));
    expect(nav.push).toHaveBeenCalledWith("/leases/bcs?store=dodge");
  });

  it("shows no BCS section without the BCS Lease Book", () => {
    setup();
    expect(screen.queryByRole("table", { name: "BCS leases" })).toBeNull();
  });

  it("warns when a running lease's notice date has passed", () => {
    const d = makeFixture();
    d.LEASES["KS-TST"].noticeDeadline = "2026-09-01";
    setup(d);
    expect(screen.getByRole("alert")).toHaveTextContent("Renewal notice date passed for 1 running lease: Testville (Sep 1, 2026)");
  });

  it("selecting a salon opens its lease file, and the address bar follows", async () => {
    const user = setup();
    await user.click(within(panel()).getByRole("row", { name: /Testville/ }));
    expect(screen.getByRole("tab", { name: "Store files" })).toHaveAttribute("aria-selected", "true");
    const file = screen.getByTestId("stc-lease-file");
    expect(file).toHaveAttribute("data-salon", "KS-TST");
    expect(within(file).getByText("Demo lease status")).toBeInTheDocument();
    expect(within(file).getByText("251 days left")).toBeInTheDocument();
    expect(within(file).getByText("Demo required action.")).toBeInTheDocument();
    expect(window.location.search).toBe("?view=files&salon=KS-TST");
  });

  it("opens on the salon an old Salon Details lease link names", () => {
    nav.params.set("salon", "KS-TST");
    nav.params.set("view", "docs");
    setup();
    expect(screen.getByRole("tab", { name: "Lease documents" })).toHaveAttribute("aria-selected", "true");
    const docs = screen.getByTestId("stc-lease-docs");
    const row = within(docs).getByText(/Testville Notice\.pdf/).closest("li") as HTMLElement;
    expect(within(row).getByText(/Unconfirmed · L-T3/)).toBeInTheDocument();
  });

  it("HVAC & CAM terms list who pays and the CAM controls per salon", async () => {
    const user = setup();
    await user.click(screen.getByRole("tab", { name: "HVAC & CAM terms" }));
    expect(within(panel()).getByRole("heading", { name: "HVAC · who pays, by salon" })).toBeInTheDocument();
    const cam = within(panel()).getByRole("heading", { name: "CAM · cost controls, by salon" }).closest(".card") as HTMLElement;
    expect(within(cam).getByText("30 days")).toBeInTheDocument();
  });

  it("Actions & billbacks marks overdue actions and keeps their source status", async () => {
    const user = setup();
    await user.click(screen.getByRole("tab", { name: "Actions & billbacks" }));
    const row = within(panel()).getByText("Demo overdue action").closest("tr")!;
    expect(within(row).getByText("37 days overdue")).toBeInTheDocument();
    expect(within(row).getByText("Open")).toBeInTheDocument();
    expect(within(row).getByText(/Status may be out of date · L-T1/)).toBeInTheDocument();
    // An action's salon opens its lease here, not in Salon Details.
    await user.click(within(row).getByRole("button", { name: "KS-TST" }));
    expect(screen.getByTestId("stc-lease-file")).toHaveAttribute("data-salon", "KS-TST");
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("says when the data is the fictional sample set", () => {
    setup(makeFixture(), { sample: true });
    expect(screen.getByTestId("stc-lease-book")).toHaveAttribute("data-sample", "true");
    expect(screen.getAllByText(/fictional sample data/).length).toBeGreaterThan(0);
  });
});
