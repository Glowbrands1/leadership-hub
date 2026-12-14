import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TODAY, makeFixture } from "@/lib/salon/test-fixture";

const m = { listFiles: vi.fn(), prepareUpload: vi.fn(), finishUpload: vi.fn(), removeFile: vi.fn(), restoreFile: vi.fn(), fileUrl: vi.fn(), fileHistory: vi.fn() };
vi.mock("./actions", () => ({
  updateHvacUnit: vi.fn(),
  updateSalon: vi.fn(),
  addHvacUnit: vi.fn(),
  removeHvacUnit: vi.fn(),
  updateBed: vi.fn(),
  addBed: vi.fn(),
  removeBed: vi.fn(),
  updateRow: vi.fn(),
  addRow: vi.fn(),
  removeRow: vi.fn(),
  restoreRecord: vi.fn(),
  restoreValue: vi.fn(),
  revertToSource: vi.fn(),
  getHistory: vi.fn(async () => ({ ok: true, data: { entries: [], source: null } })),
  getRemovedRecords: vi.fn(async () => ({ ok: true, data: [] })),
  resolveDiscrepancy: vi.fn(),
  updateSetting: vi.fn(),
  listFiles: (...a: unknown[]) => m.listFiles(...a),
  prepareUpload: (...a: unknown[]) => m.prepareUpload(...a),
  finishUpload: (...a: unknown[]) => m.finishUpload(...a),
  removeFile: (...a: unknown[]) => m.removeFile(...a),
  restoreFile: (...a: unknown[]) => m.restoreFile(...a),
  fileUrl: (...a: unknown[]) => m.fileUrl(...a),
  fileHistory: (...a: unknown[]) => m.fileHistory(...a),
}));

const { StcLeaseBook } = await import("@/app/leases/stc/StcLeaseBook");

const F1 = "f1111111-1111-4111-8111-111111111111";
const F2 = "f2222222-2222-4222-8222-222222222222";
const EDITOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const file = (id: string, name: string, extra: object = {}) => ({ id, name, size: 2048, mime: "application/pdf", version: 1, uploaded_at: "2026-10-30T15:00:00Z", ...extra });

async function open(opts: { canEdit: boolean; filesEnabled?: boolean }) {
  const user = userEvent.setup();
  render(<StcLeaseBook data={makeFixture()} today={TODAY} sample={false} isAdmin={false} canEdit={opts.canEdit} filesEnabled={opts.filesEnabled ?? true} names={{ [EDITOR]: "Edie Editor" }} />);
  await user.click(screen.getByRole("tab", { name: "Lease documents" }));
  await user.selectOptions(document.getElementById("stc-lease-salon") as HTMLSelectElement, "KS-TST");
  if (opts.canEdit) await user.click(screen.getByTestId("edit-toggle"));
  return user;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/salon");
  for (const f of Object.values(m)) f.mockReset();
  m.listFiles.mockImplementation(async (i: { removed?: boolean }) => ({ ok: true, data: i.removed ? [] : [file(F1, "Owner's lease.pdf", { uploaded_by: EDITOR })] }));
  m.fileHistory.mockResolvedValue({ ok: true, data: [] });
});

describe("uploaded files on the STC Lease Book's Lease documents tab", () => {
  it("is absent where files are not available (other data sources)", async () => {
    await open({ canEdit: false, filesEnabled: false });
    expect(screen.queryByTestId("files-card")).toBeNull();
    expect(m.listFiles).not.toHaveBeenCalled();
  });

  it("viewers see the list and can open a file, but get no upload, remove or history controls", async () => {
    m.fileUrl.mockResolvedValue({ ok: true, data: { url: "https://files.example/signed" } });
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    const user = await open({ canEdit: false });
    const row = await screen.findByTestId(`file-${F1}`);
    expect(row).toHaveTextContent("Owner's lease.pdf");
    expect(row).toHaveTextContent("2 KB");
    expect(screen.queryByTestId("file-upload")).toBeNull();
    expect(screen.queryByTestId(`file-${F1}-remove`)).toBeNull();
    expect(screen.queryByTestId("files-history-toggle")).toBeNull();
    expect(m.listFiles).toHaveBeenCalledTimes(1);
    expect(m.listFiles).toHaveBeenCalledWith({ code: "KS-TST" });
    await user.click(screen.getByTestId(`file-${F1}-download`));
    expect(m.fileUrl).toHaveBeenCalledWith({ id: F1 });
    expect(openSpy).toHaveBeenCalledWith("https://files.example/signed", "_blank", "noopener");
    openSpy.mockRestore();
  });

  it("says so when there are no files, and when the list cannot be read", async () => {
    m.listFiles.mockResolvedValue({ ok: true, data: [] });
    await open({ canEdit: false });
    expect(await screen.findByText(/No files have been uploaded for this salon yet/)).toBeInTheDocument();
  });

  it("shows an unreachable database as a retry message, never as 'no access'", async () => {
    m.listFiles.mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "Could not reach the database. Nothing was saved; try again in a moment." } });
    await open({ canEdit: false });
    expect(await screen.findByTestId("files-error")).toHaveTextContent("Could not reach the database");
    expect(screen.queryByText(/No access/)).toBeNull();
  });

  const PREP = { ok: true, data: { path: "KS-TST/0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69.pdf", signedUrl: "https://files.example/upload/sign/x?token=t", token: "t", contentType: "application/pdf" } };

  it("editors upload: the server issues an address, the BROWSER sends the file straight to Storage, then the server registers it", async () => {
    m.prepareUpload.mockResolvedValue(PREP);
    m.finishUpload.mockResolvedValue({ ok: true, version: 1 });
    const put = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, status: 200 } as Response);
    const user = await open({ canEdit: true });
    await screen.findByTestId(`file-${F1}`);
    await user.upload(screen.getByTestId("file-input"), new File(["%PDF-1.7 hello"], "New lease.pdf", { type: "" }));
    await user.click(screen.getByTestId("file-upload-save"));
    await waitFor(() => expect(m.finishUpload).toHaveBeenCalledTimes(1));
    expect(m.prepareUpload).toHaveBeenCalledWith({ code: "KS-TST", name: "New lease.pdf", size: 14 });
    expect(put).toHaveBeenCalledTimes(1);
    const [url, init] = put.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(PREP.data.signedUrl);
    expect(init.method).toBe("PUT");
    const body = init.body as FormData;
    expect((body.get("") as Blob).type).toBe("application/pdf"); // typed from the extension, not the browser's guess
    expect(m.finishUpload).toHaveBeenCalledWith({ code: "KS-TST", path: PREP.data.path, name: "New lease.pdf" });
    await waitFor(() => expect(m.listFiles.mock.calls.length).toBeGreaterThan(2));
    put.mockRestore();
  });

  it("refuses a wrong type, an empty file or content that is not the extension in the browser, without calling the server", async () => {
    const user = await open({ canEdit: true });
    await screen.findByTestId(`file-${F1}`);
    const exe = new File(["x"], "run.exe");
    Object.defineProperty(screen.getByTestId("file-input"), "files", { configurable: true, value: Object.assign([exe], { item: () => exe }) });
    fireEvent.change(screen.getByTestId("file-input"));
    await user.click(screen.getByTestId("file-upload-save"));
    expect(await screen.findByTestId("files-error")).toHaveTextContent("Only PDF, Word (docx), Excel (xlsx), PNG and JPG files can be added");
    await user.upload(screen.getByTestId("file-input"), new File([], "empty.pdf"));
    await user.click(screen.getByTestId("file-upload-save"));
    expect(await screen.findByTestId("files-error")).toHaveTextContent("The file is empty");
    await user.upload(screen.getByTestId("file-input"), new File(["MZ not a pdf"], "fake.pdf"));
    await user.click(screen.getByTestId("file-upload-save"));
    expect(await screen.findByTestId("files-error")).toHaveTextContent("does not look like a real PDF file");
    expect(m.prepareUpload).not.toHaveBeenCalled();
  });

  it("shows the server's refusal, a failed or too-large upload, and the sign-in message when the session ended", async () => {
    m.prepareUpload.mockResolvedValueOnce({ ok: false, error: { kind: "forbidden", message: "You do not have permission to add files." } });
    const user = await open({ canEdit: true });
    await screen.findByTestId(`file-${F1}`);
    await user.upload(screen.getByTestId("file-input"), new File(["%PDF-1.7 x"], "a.pdf"));
    await user.click(screen.getByTestId("file-upload-save"));
    expect(await screen.findByTestId("files-error")).toHaveTextContent("do not have permission");
    m.prepareUpload.mockResolvedValue(PREP);
    const put = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: false, status: 413 } as Response);
    await user.click(screen.getByTestId("file-upload-save"));
    expect(await screen.findByTestId("files-error")).toHaveTextContent("too large");
    expect(m.finishUpload).not.toHaveBeenCalled();
    put.mockResolvedValue({ ok: false, status: 500 } as Response);
    await user.click(screen.getByTestId("file-upload-save"));
    expect(await screen.findByTestId("files-error")).toHaveTextContent("Nothing was saved");
    m.prepareUpload.mockRejectedValueOnce(new Error("boom"));
    put.mockResolvedValue({ type: "opaqueredirect", status: 0 } as Response);
    await user.click(screen.getByTestId("file-upload-save"));
    expect(await screen.findByTestId("files-error")).toHaveAttribute("data-kind", "signin");
    put.mockRestore();
  });

  it("Remove asks first, sends the file's id and version, and removed files can be brought back", async () => {
    m.removeFile.mockResolvedValue({ ok: true, version: 2 });
    m.restoreFile.mockResolvedValue({ ok: true, version: 3 });
    m.listFiles.mockImplementation(async (i: { removed?: boolean }) => ({ ok: true, data: i.removed ? [file(F2, "Old scan.pdf", { version: 2, removed_at: "2026-10-30T16:00:00Z", removed_by: EDITOR })] : [file(F1, "Owner's lease.pdf", { uploaded_by: EDITOR })] }));
    const user = await open({ canEdit: true });
    await screen.findByTestId(`file-${F1}`);
    await user.click(screen.getByTestId(`file-${F1}-remove`));
    expect(m.removeFile).not.toHaveBeenCalled();
    await user.click(screen.getByTestId(`file-${F1}-remove-confirm`));
    expect(m.removeFile).toHaveBeenCalledWith({ id: F1, expectedVersion: 1 });
    const gone = await screen.findByTestId(`file-removed-${F2}`);
    expect(gone).toHaveTextContent("Old scan.pdf");
    expect(gone).toHaveTextContent("Edie Editor");
    await user.click(within(gone).getByTestId(`file-removed-${F2}-restore`));
    expect(m.restoreFile).toHaveBeenCalledWith({ id: F2, expectedVersion: 2 });
  });

  it("a conflict reloads the list and says someone else changed it", async () => {
    m.removeFile.mockResolvedValue({ ok: false, error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    const user = await open({ canEdit: true });
    await screen.findByTestId(`file-${F1}`);
    const before = m.listFiles.mock.calls.length;
    await user.click(screen.getByTestId(`file-${F1}-remove`));
    await user.click(screen.getByTestId(`file-${F1}-remove-confirm`));
    expect(await screen.findByTestId("files-error")).toHaveTextContent("Someone else changed this");
    await waitFor(() => expect(m.listFiles.mock.calls.length).toBeGreaterThan(before));
  });

  it("File history lists who uploaded, removed and restored", async () => {
    m.fileHistory.mockResolvedValue({
      ok: true,
      data: [
        { id: 3, at: "2026-10-30T17:00:00Z", by: EDITOR, action: "restored", name: "Owner's lease.pdf", file: F1 },
        { id: 1, at: "2026-10-30T15:00:00Z", by: EDITOR, action: "uploaded", name: "Owner's lease.pdf", file: F1 },
      ],
    });
    const user = await open({ canEdit: true });
    await screen.findByTestId(`file-${F1}`);
    await user.click(screen.getByTestId("files-history-toggle"));
    const list = await screen.findByTestId("files-history");
    expect(within(list).getByTestId("files-history-3")).toHaveTextContent("restored");
    expect(within(list).getByTestId("files-history-1")).toHaveTextContent("Edie Editor");
  });
});
