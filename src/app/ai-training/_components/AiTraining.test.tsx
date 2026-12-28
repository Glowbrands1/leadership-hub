import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

let search = new URLSearchParams();
const replace = vi.fn((url: string) => {
  search = new URLSearchParams(url.split("?")[1] ?? "");
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/ai-training",
  useSearchParams: () => search,
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
}));
const submit = vi.fn();
const edit = vi.fn();
const prepareFile = vi.fn();
const finishFile = vi.fn();
const openFile = vi.fn();
vi.mock("../actions", () => ({
  submitLessonResponseAction: (...a: unknown[]) => submit(...a),
  editMySubmissionAction: (...a: unknown[]) => edit(...a),
  prepareTrainingFileAction: (...a: unknown[]) => prepareFile(...a),
  finishTrainingFileAction: (...a: unknown[]) => finishFile(...a),
  openTrainingFileAction: (...a: unknown[]) => openFile(...a),
  putFixtureTrainingFileAction: vi.fn(),
  saveLessonAction: vi.fn(),
  setLessonStatusAction: vi.fn(),
  deleteLessonAction: vi.fn(),
  moveLessonAction: vi.fn(),
  saveModuleAction: vi.fn(),
  addTrackAction: vi.fn(),
  savePageAction: vi.fn(),
  reviewSubmissionAction: (...a: unknown[]) => review(...a),
  setSubmissionPeriodAction: (...a: unknown[]) => setPeriod(...a),
  setAssignmentMarkAction: (...a: unknown[]) => mark(...a),
  addAssignmentPeopleAction: vi.fn(),
  removeAssignmentPersonAction: vi.fn(),
}));
const mark = vi.fn((...a: unknown[]) => Promise.resolve({ ok: true, args: a.length }));
const setPeriod = vi.fn((...a: unknown[]) => Promise.resolve({ ok: true, args: a.length }));
const review = vi.fn((...a: unknown[]) => Promise.resolve({ ok: true, args: a.length }));

import type { TrainingCatalog, TrainingSubmission } from "@/lib/ai-training/types";
import { LessonScreen } from "./LessonScreen";
import { ManageScreen } from "./ManageScreen";
import { TrainingHome, type TrainingHomeData } from "./TrainingHome";

/** Synthetic program (example titles only). */
const CATALOG: TrainingCatalog = {
  tracks: [
    { id: "t1", slug: "example-track", title: "Example Track", sortOrder: 1 },
    { id: "t2", slug: "second-track", title: "Second Track", sortOrder: 2 },
  ],
  modules: [{ id: "m1", trackId: "t1", slug: "module-1-basics", title: "Module 1: Basics", sortOrder: 1, adminOnly: false }],
  lessons: [
    { id: "l1", trackId: "t1", moduleId: "m1", slug: "make-it-prove-it", title: "Make It Prove It", summary: "Ask for sources.", weekNumber: 3, sortOrder: 1, status: "published", publishedAt: null },
    { id: "l2", trackId: "t1", moduleId: "m1", slug: "example-draft", title: "Example draft", summary: null, weekNumber: 4, sortOrder: 2, status: "draft", publishedAt: null },
    { id: "l3", trackId: "t2", moduleId: null, slug: "other", title: "Other track lesson", summary: null, weekNumber: 1, sortOrder: 1, status: "published", publishedAt: null },
  ],
};
const MINE: TrainingSubmission[] = [
  { id: "s1", lessonId: "l1", lessonTitle: "Make It Prove It", lessonHref: "/ai-training/example-track/make-it-prove-it", userName: "Pat Example", title: "My first try", body: "What I tried", linkUrl: null, files: [], status: "changes_requested", feedback: "Add the sources you got.", reviewedByName: "Sam Sample", reviewedAt: "2026-11-20T15:00:00Z", createdAt: "2026-11-19T15:00:00Z" },
];
const DATA: TrainingHomeData = {
  catalog: CATALOG,
  policy: { key: "policy", title: "AI Access & Use Policy", bodyMd: "## Example policy\nUse approved tools only.", updatedAt: null },
  bestPractices: null,
  announcement: { key: "announcement", title: "Announcement", bodyMd: "Welcome to **example** training.", updatedAt: null },
  mine: MINE,
};

beforeEach(() => {
  search = new URLSearchParams();
  replace.mockClear();
  submit.mockReset();
});

describe("AI Training home", () => {
  it("shows the announcement, the tracks and the first track's lessons by module", () => {
    render(<TrainingHome canEdit={false} data={DATA} />);
    expect(screen.getByRole("heading", { level: 1, name: "AI Training" })).toBeTruthy();
    expect(screen.getByText("example")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Example Track/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: /Make It Prove It/ }).getAttribute("href")).toBe("/ai-training/example-track/make-it-prove-it");
    expect(screen.getByText("Basics")).toBeTruthy();
    expect(screen.queryByText("Other track lesson")).toBeNull();
    expect(screen.queryByRole("link", { name: /Manage training/ })).toBeNull();
  });

  it("switches track and tab through the address, so a link opens the same view", async () => {
    render(<TrainingHome canEdit={false} data={DATA} />);
    await userEvent.click(screen.getByRole("button", { name: /Second Track/ }));
    expect(replace).toHaveBeenLastCalledWith("/ai-training?track=second-track", { scroll: false });
    await userEvent.click(screen.getByRole("tab", { name: "My submissions (1)" }));
    expect(replace).toHaveBeenLastCalledWith(expect.stringContaining("tab=submissions"), { scroll: false });
  });

  it("lists the person's submissions with the reviewer's feedback", () => {
    search = new URLSearchParams("tab=submissions");
    render(<TrainingHome canEdit={false} data={DATA} />);
    expect(screen.getByText("My first try")).toBeTruthy();
    expect(screen.getByText("Changes requested")).toBeTruthy();
    expect(screen.getByText("Add the sources you got.")).toBeTruthy();
    expect(screen.getByText("Feedback from Sam Sample")).toBeTruthy();
  });

  it("shows the files on a submission and opens one through a short-lived link", async () => {
    openFile.mockResolvedValue({ ok: true, data: { kind: "url", url: "https://storage.example.test/signed" } });
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    const withFile: TrainingSubmission = { ...MINE[0], files: [{ name: "Lesson 4.docx", path: "00000000-0000-4000-8000-0000000000e1/abcdef123456-Lesson_4.docx", size: 48213 }] };
    search = new URLSearchParams("tab=submissions");
    render(<TrainingHome canEdit={false} data={{ ...DATA, mine: [withFile] }} />);
    await userEvent.click(screen.getByRole("button", { name: /Lesson 4\.docx/ }));
    expect(openFile).toHaveBeenCalledWith({ path: withFile.files[0].path, name: "Lesson 4.docx" });
    await waitFor(() => expect(opened).toHaveBeenCalledWith("https://storage.example.test/signed", "_blank", "noopener,noreferrer"));
    opened.mockRestore();
  });

  it("offers Manage training, with the count waiting for review, to editors only", () => {
    render(<TrainingHome canEdit pendingReviews={2} data={DATA} />);
    expect(screen.getByRole("link", { name: "Manage training · 2 to review" }).getAttribute("href")).toBe("/ai-training/manage");
  });

  it("says how lessons arrive when there are none yet", () => {
    render(<TrainingHome canEdit data={{ ...DATA, catalog: { tracks: [], modules: [], lessons: [] } }} />);
    expect(screen.getByText(/Also publish to Leadership Hub/)).toBeTruthy();
  });
});

describe("AI Training lesson", () => {
  const view = {
    track: CATALOG.tracks[0],
    module: CATALOG.modules[0],
    lesson: { ...CATALOG.lessons[0], updatedAt: "", bodyMd: "## Objective\nWrite a prompt that cites sources.\n\n## Practice\n### Step 1: Ask\nTry it.\n\n## Submit\nShare the prompt you used." },
  };

  it("lays the lesson out in its blocks and submits a response for review", async () => {
    submit.mockResolvedValue({ ok: true });
    render(<LessonScreen view={view} mine={[]} canEdit={false} nav={{ position: 1, total: 2, prev: null, next: { href: "/ai-training/example-track/x", label: "Lesson 2: X" } }} />);
    expect(screen.getByRole("heading", { level: 1, name: "Make It Prove It" })).toBeTruthy();
    expect(screen.getByText("Lesson 1 of 2")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Objective" })).toBeTruthy();
    expect(screen.getByText("Write a prompt that cites sources.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Lesson 2: X/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "+ Submit your work" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText("Your response"), "Here is what I did");
    await userEvent.click(within(dialog).getByRole("button", { name: "Submit" }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith({ lessonId: "l1", title: "", body: "Here is what I did", linkUrl: "", files: [] }));
    await waitFor(() => expect(screen.getByText(/your submission was sent for review/)).toBeTruthy());
  });

  it("shows the database's refusal in the dialog", async () => {
    submit.mockResolvedValue({ ok: false, message: "Write a response or attach a file." });
    render(<LessonScreen view={view} mine={[]} canEdit />);
    expect(screen.getByRole("link", { name: "Edit" }).getAttribute("href")).toBe("/ai-training/manage/lessons/l1");
    await userEvent.click(screen.getByRole("button", { name: "+ Submit your work" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Submit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Write a response or attach a file.");
  });

  // A manager, 7 Dec 2026, by email: "I was not able to upload my lesson 4 through the new leadership hub." — "I can see the
  // option to submit, but I cannot attach a document." Before this change the dialog had a title, a text box and a link,
  // and no way to attach a file (this test fails there: there is no "Attach a file" control).
  it("attaches a document to a response and sends it with nothing else filled in", async () => {
    submit.mockResolvedValue({ ok: true });
    prepareFile.mockResolvedValue({ ok: true, data: { mode: "storage", path: "00000000-0000-4000-8000-0000000000e1/abcdef123456-Lesson_4.docx", signedUrl: "https://storage.example.test/upload", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" } });
    finishFile.mockResolvedValue({ ok: true, data: { name: "Lesson 4.docx", path: "00000000-0000-4000-8000-0000000000e1/abcdef123456-Lesson_4.docx", size: 48213 } });
    const put = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    render(<LessonScreen view={view} mine={[]} canEdit={false} />);
    await userEvent.click(screen.getByRole("button", { name: "+ Submit your work" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Attach a file (optional)")).toBeTruthy();
    expect(within(dialog).getByText(/PDF, Word, Excel, PowerPoint, PNG or JPG, up to 25 MB each/)).toBeTruthy();
    const docx = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4])], "Lesson 4.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    await userEvent.upload(within(dialog).getByLabelText("Attach a file"), docx);
    expect(await within(dialog).findByText(/Lesson 4\.docx/)).toBeTruthy();
    expect(prepareFile).toHaveBeenCalledWith({ name: "Lesson 4.docx", size: docx.size });
    expect(put).toHaveBeenCalledWith("https://storage.example.test/upload", expect.objectContaining({ method: "PUT" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Submit" }));
    await waitFor(() =>
      expect(submit).toHaveBeenCalledWith({ lessonId: "l1", title: "", body: "", linkUrl: "", files: [{ name: "Lesson 4.docx", path: "00000000-0000-4000-8000-0000000000e1/abcdef123456-Lesson_4.docx" }] }),
    );
    put.mockRestore();
  });

  it("refuses a file that is not what its name says, before uploading it", async () => {
    prepareFile.mockClear();
    render(<LessonScreen view={view} mine={[]} canEdit={false} />);
    await userEvent.click(screen.getByRole("button", { name: "+ Submit your work" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.upload(within(dialog).getByLabelText("Attach a file"), new File(["just text"], "Lesson 4.pdf", { type: "application/pdf" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Lesson 4.pdf does not look like a real PDF file, so it was not attached.");
    expect(prepareFile).not.toHaveBeenCalled();
  });

  it("says when a lesson is not available", () => {
    render(<LessonScreen view={null} mine={[]} canEdit={false} />);
    expect(screen.getByText(/Lesson not found/)).toBeTruthy();
  });
});

describe("Manage AI Training", () => {
  it("lists lessons with their status, and opens Submissions with the count to review", async () => {
    const pending = { ...MINE[0], id: "s2", status: "pending" as const, feedback: "" };
    render(<ManageScreen data={{ catalog: CATALOG, pages: [], submissions: [pending, MINE[0]] }} />);
    expect(screen.getByText("Make It Prove It")).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
    expect(screen.getByRole("link", { name: "+ New lesson" }).getAttribute("href")).toBe("/ai-training/manage/lessons/new?track=t1");
    await userEvent.click(screen.getByRole("tab", { name: "Submissions (1 to review)" }));
    expect(screen.getByText(/Pat Example ·/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  });

  // Madeline, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its not showing on my leadership hub. can you
  // ensure these are all connected?"
  it("lists work submitted in Ask Sunny with its app, saves its review there, and opens its files through it", async () => {
    const sunny: TrainingSubmission = {
      ...MINE[0],
      id: "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f",
      source: "sunny",
      userName: "Dana Whitlock",
      title: "Lesson 21",
      lessonTitle: "Lesson 21: Prompts",
      lessonHref: "https://sunny.example.test/ai-training/prompts",
      status: "pending",
      feedback: "",
      files: [{ name: "Lesson 21.pdf", path: "u/abc-Lesson_21.pdf", size: 1200 }],
    };
    openFile.mockResolvedValueOnce({ ok: true, data: { kind: "url", url: "https://storage.example.test/signed" } });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<ManageScreen data={{ catalog: CATALOG, pages: [], submissions: [sunny], remoteProblems: ["Ask Bubbles could not be reached just now. Try again in a minute."] }} initialTab="submissions" />);
    expect(screen.getByRole("tab", { name: "Submissions (1 to review)" })).toBeTruthy();
    expect(screen.getByTestId("submission-app").textContent).toBe("Ask Sunny");
    expect(screen.getByRole("alert").textContent).toMatch(/Ask Bubbles could not be reached/);
    expect(screen.getByRole("link", { name: /Lesson 21: Prompts/ }).getAttribute("href")).toBe("https://sunny.example.test/ai-training/prompts");
    await userEvent.click(screen.getByRole("button", { name: /Lesson 21\.pdf/ }));
    expect(openFile).toHaveBeenCalledWith({ path: "u/abc-Lesson_21.pdf", name: "Lesson 21.pdf", source: "sunny", submissionId: sunny.id });
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(review).toHaveBeenCalledWith({ id: sunny.id, status: "approved", feedback: "", source: "sunny" });
    open.mockRestore();
  });
});

/*
 * Pau, 15 Dec 2026, on the Assignments grid in Ask Sunny / Ask Bubbles: "add it" (to the Hub), and "make sure this syncs
 * to those who actually submitted ... and if approved make sure it also syncs here". Invented people.
 */
describe("AI Training -> Assignments in the Hub", () => {
  beforeEach(() => {
    search = new URLSearchParams("tab=assignments");
    mark.mockClear();
  });
  const tracker = {
    people: [
      { id: "11111111-1111-4111-8111-111111111111", name: "Wren", group: "STC", startDate: null, sortOrder: null },
      { id: "22222222-2222-4222-8222-222222222222", name: "Oskar Penhallow", group: "STC", startDate: null, sortOrder: null },
    ],
    marks: [],
    submissions: [{ name: "Oskar Penhallow", day: "2026-12-04", status: "approved" as const, app: "Ask Sunny" }],
    unreachable: ["Ask Bubbles"],
  };

  it("the tab is there only when the page sends the tracker (AI Training editors)", () => {
    render(<TrainingHome canEdit={false} data={DATA} />);
    expect(screen.queryByRole("tab", { name: "Assignments" })).toBeNull();
  });

  it("approved work reads Done without a click; an app that could not be read is named", async () => {
    render(<TrainingHome canEdit data={DATA} assignments={{ tracker, today: "2026-12-15" }} />);
    expect(screen.getByRole("tab", { name: "Assignments", selected: true })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Oskar Penhallow, Dec 2026, 1st to 15th: Done (submission approved)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Wren, Dec 2026, 1st to 15th: Due" })).toBeTruthy();
    expect(screen.getByText(/Could not read submissions from Ask Bubbles/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Mark Wren done for Dec 1–15, 2026" }));
    await waitFor(() => expect(mark).toHaveBeenCalledWith({ personId: "11111111-1111-4111-8111-111111111111", month: "2026-12", half: 0, state: "done" }));
  });
});

/*
 * Pau, 28 Dec 2026: "its not syncing i think" / "should be done (late)". The invented names stand in for the people on
 * the tracker that day.
 */
describe("late work, work waiting behind a Done, and a short review count", () => {
  const FIRST = { month: "2026-12", half: 0 as const };
  const SECOND = { month: "2026-12", half: 1 as const };
  const periods = { options: [SECOND, FIRST], current: { "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f": SECOND } };
  const sent: TrainingSubmission = { ...MINE[0], id: "6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f", source: "bubbles", status: "pending", feedback: "" };

  it("the reviewer chooses the period while approving", async () => {
    review.mockClear();
    render(<ManageScreen data={{ catalog: CATALOG, pages: [], submissions: [sent], periods }} initialTab="submissions" />);
    await userEvent.selectOptions(screen.getByLabelText("Counts for"), "Dec 1–15, 2026");
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(review).toHaveBeenCalledWith({ id: sent.id, status: "approved", feedback: "", source: "bubbles", period: FIRST });
  });

  it("the period of work already approved can be changed", async () => {
    render(<ManageScreen data={{ catalog: CATALOG, pages: [], submissions: [{ ...sent, status: "approved" }], periods }} initialTab="submissions" />);
    await userEvent.click(screen.getByRole("tab", { name: "Approved" }));
    expect(screen.queryByRole("button", { name: "Save period" })).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText("Counts for"), "Dec 1–15, 2026");
    await userEvent.click(screen.getByRole("button", { name: "Save period" }));
    expect(setPeriod).toHaveBeenCalledWith({ id: sent.id, source: "bubbles", period: FIRST });
  });

  it("the grid reads Done (late), and Done with one more to review", () => {
    search = new URLSearchParams("tab=assignments");
    const person = (id: string, name: string) => ({ id, name, group: null, startDate: null, sortOrder: null });
    const tracker = {
      people: [person("p1", "Wren"), person("p2", "Oskar Penhallow")],
      marks: [],
      submissions: [
        { name: "Wren", day: "2026-12-16", status: "approved" as const, app: "Leadership Hub", period: FIRST },
        { name: "Oskar Penhallow", day: "2026-12-19", status: "approved" as const, app: "Ask Bubbles" },
        { name: "Oskar Penhallow", day: "2026-12-27", status: "pending" as const, app: "Ask Bubbles" },
      ],
    };
    render(<TrainingHome canEdit data={DATA} assignments={{ tracker, today: "2026-12-28" }} />);
    expect(screen.getByRole("img", { name: "Wren, Dec 2026, 1st to 15th: Done (late) (submission approved)" }).textContent).toContain("Done (late)");
    expect(screen.getByRole("img", { name: "Oskar Penhallow, Dec 2026, 16th to month end: Done (submission approved), 1 more to review" }).textContent).toContain("· 1 to review");
  });

  it("an app that refuses the account is named beside the review count, for editors only", () => {
    const why = "You are not on Ask Bubbles's AI Training editor list, so its submissions cannot be shown or reviewed here.";
    const { unmount } = render(<TrainingHome canEdit data={DATA} pendingReviews={1} reviewProblems={[why]} />);
    expect(screen.getByRole("alert").textContent).toBe(`The number to review may be too low.${why}`);
    unmount();
    render(<TrainingHome canEdit={false} data={DATA} reviewProblems={[why]} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
