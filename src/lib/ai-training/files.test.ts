import { describe, expect, it, vi } from "vitest";
import { buildTrainingPath, cleanSubmissionFiles, parseTrainingPath, toSubmissionFiles, trainingDownloadName, validateTrainingUpload } from "./files";
import { finishTrainingUpload, openTrainingFile, prepareTrainingUpload, type TrainingFilesClient } from "./files.server";

/** Files on an AI Training response (a manager, 7 Dec 2026: "I can see the option to submit, but I cannot attach a document."). */
const ME = "00000000-0000-4000-8000-0000000000e1";
const OTHER = "00000000-0000-4000-8000-0000000000e2";
const PATH = `${ME}/abcdef123456-Lesson_4.docx`;

describe("the rules a file must meet", () => {
  it("takes PDF, Word, Excel, PowerPoint, PNG and JPG up to 25 MB", () => {
    for (const name of ["Lesson 4.docx", "a.pdf", "a.xlsx", "a.pptx", "a.png", "a.jpg", "a.JPEG"]) expect(validateTrainingUpload(name, 10)).toBeNull();
    expect(validateTrainingUpload("run.exe", 10)).toMatch(/Only PDF, Word/);
    expect(validateTrainingUpload("a.pdf", 26_214_401)).toMatch(/larger than 25 MB/);
    expect(validateTrainingUpload("a.pdf", 0)).toBe("The file is empty.");
    expect(validateTrainingUpload("../a.pdf", 1)).toMatch(/slashes/);
    expect(validateTrainingUpload(".pdf", 1)).toMatch(/needs a name/);
  });

  it("stores a file in its author's own folder, under a clean name", () => {
    expect(buildTrainingPath(ME, "abcdef123456", "Lesson 4 (final).docx")).toBe(`${ME}/abcdef123456-Lesson_4_final.docx`);
    expect(buildTrainingPath(ME, "abcdef123456", "photo.JPEG")).toBe(`${ME}/abcdef123456-photo.jpg`);
    expect(buildTrainingPath("not-a-user", "abcdef123456", "a.pdf")).toBeNull();
    expect(parseTrainingPath(PATH)).toEqual({ owner: ME, ext: "docx" });
    expect(parseTrainingPath(`${ME}/../${OTHER}/abcdef123456-a.pdf`)).toBeNull();
    expect(parseTrainingPath(`${ME}/x/abcdef123456-a.pdf`)).toBeNull();
  });

  it("checks what a submit sends: at most 5, real paths, each once", () => {
    expect(cleanSubmissionFiles(undefined)).toEqual([]);
    expect(cleanSubmissionFiles([{ name: " Lesson 4.docx ", path: PATH }, { name: "again", path: PATH }])).toEqual([{ name: "Lesson 4.docx", path: PATH }]);
    expect(cleanSubmissionFiles(Array.from({ length: 6 }, () => ({ name: "a", path: PATH })))).toBe("Attach 5 files at most.");
    expect(cleanSubmissionFiles([{ name: "a", path: "elsewhere/a.pdf" }])).toMatch(/could not be read/);
    expect(cleanSubmissionFiles("nope")).toMatch(/could not be read/);
  });

  it("reads the database's list defensively and names a download after what was attached", () => {
    expect(toSubmissionFiles([{ name: "Lesson 4.docx", path: PATH, size: 48213 }, null, { name: "x" }])).toEqual([{ name: "Lesson 4.docx", path: PATH, size: 48213 }]);
    expect(toSubmissionFiles(null)).toEqual([]);
    expect(trainingDownloadName("Lesson 4", PATH)).toBe("Lesson 4.docx");
    expect(trainingDownloadName("", PATH)).toBe("Lesson_4.docx");
  });
});

function client(over: Partial<{ user: { id: string } | null; upload: unknown; sign: unknown }> = {}) {
  const createSignedUploadUrl = vi.fn(async (path: string) => (over.upload as never) ?? { data: { signedUrl: `https://storage.example.test/up/${path}`, token: "t", path }, error: null });
  const createSignedUrl = vi.fn(async () => (over.sign as never) ?? { data: { signedUrl: "https://storage.example.test/signed" }, error: null });
  const c: TrainingFilesClient = {
    auth: { getUser: async () => ({ data: { user: over.user === undefined ? { id: ME } : over.user } }) },
    storage: { from: () => ({ createSignedUploadUrl, createSignedUrl }) },
  };
  return { c, createSignedUploadUrl, createSignedUrl };
}
const response = (bytes: number[], total: number, status = 206) => ({
  ok: status < 300,
  status,
  headers: { get: (h: string) => (h.toLowerCase() === "content-range" ? `bytes 0-15/${total}` : null) },
  arrayBuffer: async () => new Uint8Array(bytes).buffer,
});

describe("the server steps, as the signed-in person", () => {
  it("prepare: a one-time upload address in the person's own folder", async () => {
    const { c, createSignedUploadUrl } = client();
    const r = await prepareTrainingUpload({ client: c, random: () => "abcdef123456" }, { name: "Lesson 4.docx", size: 48213 });
    expect(r).toMatchObject({ ok: true, data: { mode: "storage", path: PATH } });
    expect(createSignedUploadUrl).toHaveBeenCalledWith(PATH);
    expect(await prepareTrainingUpload({ client: client({ user: null }).c }, { name: "a.pdf", size: 1 })).toMatchObject({ ok: false, message: /sign-in has expired/ });
    expect(await prepareTrainingUpload({ client: c }, { name: "a.exe", size: 1 })).toMatchObject({ ok: false });
  });

  it("finish: refuses a file that is not what its name says, and takes the size Storage has", async () => {
    const { c } = client();
    const docx = await finishTrainingUpload({ client: c }, { path: PATH, name: "Lesson 4.docx" }, async () => response([0x50, 0x4b, 3, 4], 48213));
    expect(docx).toEqual({ ok: true, data: { name: "Lesson 4.docx", path: PATH, size: 48213 } });
    const fake = await finishTrainingUpload({ client: c }, { path: PATH, name: "Lesson 4.docx" }, async () => response([0x25, 0x50, 0x44, 0x46], 10));
    expect(fake).toMatchObject({ ok: false, message: "The file does not look like a real DOCX file, so it was not attached." });
    const big = await finishTrainingUpload({ client: c }, { path: PATH, name: "Lesson 4.docx" }, async () => response([0x50, 0x4b], 26_214_401));
    expect(big).toMatchObject({ ok: false, message: "The file is larger than 25 MB." });
  });

  it("finish: never vouches for a file in someone else's folder", async () => {
    const r = await finishTrainingUpload({ client: client().c }, { path: `${OTHER}/abcdef123456-Lesson_4.docx`, name: "Lesson 4.docx" }, async () => response([0x50, 0x4b], 10));
    expect(r).toMatchObject({ ok: false });
  });

  it("open: a one-hour link named after the attached file; a file Storage does not show is reported plainly", async () => {
    const { c, createSignedUrl } = client();
    const r = await openTrainingFile({ client: c }, { path: PATH, name: "Lesson 4.docx" }, async () => response([0], 1));
    expect(r).toEqual({ ok: true, data: { kind: "url", url: "https://storage.example.test/signed" } });
    expect(createSignedUrl).toHaveBeenCalledWith(PATH, 3600, { download: "Lesson 4.docx" });
    const hidden = await openTrainingFile({ client: client({ sign: { data: null, error: { message: "Object not found" } } }).c }, { path: PATH }, async () => response([0], 1));
    expect(hidden).toMatchObject({ ok: false, message: /could not be found/ });
  });
});
