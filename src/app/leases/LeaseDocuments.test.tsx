import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  listLeaseDocuments: vi.fn(),
  prepareLeaseUpload: vi.fn(),
  finishLeaseUpload: vi.fn(),
  removeLeaseDocument: vi.fn(),
  leaseDocumentUrl: vi.fn(),
  analyzeLeaseDocument: vi.fn(),
  listLeaseBookUpdates: vi.fn(),
  approveLeaseBookUpdate: vi.fn(),
  rejectLeaseBookUpdate: vi.fn(),
}));
vi.mock("./actions", () => actions);

import { LEASE_BOOK } from "@/lib/data/lease-book";
import { LeaseDocuments } from "./LeaseDocuments";

// An extra PDF a hub admin added for Lee's Summit (not one of the listed slots).
const DOC = {
  id: "0f8fad5b-d9cb-469f-a165-70867728950e",
  store: "lees-summit",
  name: "2026 CAM reconciliation.pdf",
  size: 2048,
  version: 1,
  uploaded_at: "2026-11-24",
};

describe("Lease documents", () => {
  beforeEach(() => {
    Object.values(actions).forEach((f) => f.mockReset());
    actions.listLeaseBookUpdates.mockResolvedValue({ ok: true, data: [] });
  });

  it("lets hub admins add a PDF for a store and preview or remove it", async () => {
    actions.listLeaseDocuments.mockResolvedValue({
      ok: true,
      data: { canUpload: true, documents: [DOC] },
    });
    actions.leaseDocumentUrl.mockResolvedValue({
      ok: true,
      data: { url: "https://s.test/doc.pdf" },
    });
    const user = userEvent.setup();
    render(<LeaseDocuments book={LEASE_BOOK} />);
    const lees = await screen.findByRole("heading", { name: "Lee's Summit" });
    const card = lees.closest("section")!;
    await waitFor(() =>
      expect(
        within(card).getByRole("button", { name: "Upload PDF" }),
      ).toBeInTheDocument(),
    );
    // Every listed document is on file, so no slot asks for an upload; the extra one can be removed.
    expect(
      within(card).queryAllByRole("button", { name: "Upload" }),
    ).toHaveLength(0);
    expect(
      within(card).getByRole("button", {
        name: "Remove 2026 CAM reconciliation",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("26 of 26 uploaded · 1 more")).toBeInTheDocument();
    await user.click(
      within(card).getByRole("button", { name: "2026 CAM reconciliation" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "2026 CAM reconciliation",
    });
    expect(dialog.querySelector("iframe")?.getAttribute("src")).toBe(
      "https://s.test/doc.pdf",
    );
    expect(actions.leaseDocumentUrl).toHaveBeenCalledWith({ id: DOC.id });
  });

  it("previews a signed document on file, with no upload controls for people who can only read", async () => {
    actions.listLeaseDocuments.mockResolvedValue({
      ok: true,
      data: { canUpload: false, documents: [] },
    });
    const user = userEvent.setup();
    render(<LeaseDocuments book={LEASE_BOOK} />);
    await screen.findByText("26 of 26 uploaded");
    expect(
      screen.queryByRole("button", { name: "Upload PDF" }),
    ).not.toBeInTheDocument();
    expect(screen.queryAllByText("Not uploaded yet")).toHaveLength(0);
    await user.click(
      screen.getByRole("button", {
        name: "7.6 Lease Assignment -Lee's Summit 7.26.22",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "7.6 Lease Assignment -Lee's Summit 7.26.22",
    });
    expect(dialog.querySelector("iframe")?.getAttribute("src")).toBe(
      "/leases/docs/lees-summit/7-6-lease-assignment-lees-summit-7-26-22.pdf",
    );
  });

  it("shows an update read from a document and approves only the ticked changes", async () => {
    actions.listLeaseDocuments.mockResolvedValue({
      ok: true,
      data: { canUpload: true, documents: [] },
    });
    actions.listLeaseBookUpdates.mockResolvedValue({
      ok: true,
      data: [
        {
          id: "2f8fad5b-d9cb-469f-a165-70867728950e",
          store: "kearney",
          documentId: "0f8fad5b-d9cb-469f-a165-70867728950e",
          document: "Second Amendment.pdf",
          summary: "Second Amendment: extends the term to 2031.",
          changes: [
            {
              field: "exp",
              label: "Current term ends",
              current: "2028-12-31",
              proposed: "2031-12-31",
              page: "p.1 §2",
              reason: "Term extended.",
            },
            {
              field: "mo",
              label: "Monthly base rent",
              current: 4200,
              proposed: 4400,
              page: "p.1 §3",
              reason: "New rent.",
            },
          ],
        },
      ],
    });
    actions.approveLeaseBookUpdate.mockResolvedValue({
      ok: true,
      data: { version: 1 },
    });
    const user = userEvent.setup();
    render(<LeaseDocuments book={LEASE_BOOK} />);
    await screen.findByText(/2 changes waiting for review/);
    await user.click(screen.getByRole("button", { name: "Review" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Review changes · Kearney",
    });
    expect(within(dialog).getByText("2031-12-31")).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("checkbox", {
        name: "Approve Monthly base rent",
      }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Approve 1 change" }),
    );
    expect(actions.approveLeaseBookUpdate).toHaveBeenCalledWith({
      id: "2f8fad5b-d9cb-469f-a165-70867728950e",
      fields: ["exp"],
    });
    await screen.findByText('Dashboard updated from "Second Amendment".');
  });
});
