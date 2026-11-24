import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  listLeaseDocuments: vi.fn(),
  prepareLeaseUpload: vi.fn(),
  finishLeaseUpload: vi.fn(),
  removeLeaseDocument: vi.fn(),
  leaseDocumentUrl: vi.fn(),
}));
vi.mock("./actions", () => actions);

import { LEASE_BOOK } from "@/lib/data/lease-book";
import { LeaseDocuments } from "./LeaseDocuments";

const DOC = { id: "0f8fad5b-d9cb-469f-a165-70867728950e", store: "dodge", name: "5.1 Lease Term Agreement 12.16.21.pdf", size: 2048, version: 1, uploaded_at: "2026-11-24" };

describe("Lease documents", () => {
  beforeEach(() => Object.values(actions).forEach((f) => f.mockReset()));

  it("lets hub admins upload into each slot and preview or remove an uploaded file", async () => {
    actions.listLeaseDocuments.mockResolvedValue({ ok: true, data: { canUpload: true, documents: [DOC] } });
    actions.leaseDocumentUrl.mockResolvedValue({ ok: true, data: { url: "https://s.test/doc.pdf" } });
    const user = userEvent.setup();
    render(<LeaseDocuments book={LEASE_BOOK} />);
    const dodge = await screen.findByRole("heading", { name: "Dodge" });
    const card = dodge.closest("section")!;
    await waitFor(() => expect(within(card).getByRole("button", { name: "Upload PDF" })).toBeInTheDocument());
    // The slot without a file offers Upload; the slot with the uploaded file opens it and offers Remove.
    expect(within(card).getByRole("button", { name: "Upload" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Remove 5.1 Lease Term Agreement 12.16.21" })).toBeInTheDocument();
    expect(screen.getByText("4 of 26 uploaded")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "5.1 Lease Term Agreement 12.16.21" }));
    const dialog = await screen.findByRole("dialog", { name: "5.1 Lease Term Agreement 12.16.21" });
    expect(dialog.querySelector("iframe")?.getAttribute("src")).toBe("https://s.test/doc.pdf");
    expect(actions.leaseDocumentUrl).toHaveBeenCalledWith({ id: DOC.id });
  });

  it("shows no upload controls to people who can only read", async () => {
    actions.listLeaseDocuments.mockResolvedValue({ ok: true, data: { canUpload: false, documents: [] } });
    render(<LeaseDocuments book={LEASE_BOOK} />);
    await screen.findByText("3 of 26 uploaded");
    expect(screen.queryByRole("button", { name: "Upload PDF" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Not uploaded yet").length).toBe(23);
  });
});
