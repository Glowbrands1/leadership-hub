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
vi.mock("../actions", () => ({
  submitLessonResponseAction: (...a: unknown[]) => submit(...a),
  editMySubmissionAction: vi.fn(),
  saveLessonAction: vi.fn(),
  setLessonStatusAction: vi.fn(),
  deleteLessonAction: vi.fn(),
  moveLessonAction: vi.fn(),
  saveModuleAction: vi.fn(),
  addTrackAction: vi.fn(),
  savePageAction: vi.fn(),
  reviewSubmissionAction: vi.fn(),
}));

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
  { id: "s1", lessonId: "l1", lessonTitle: "Make It Prove It", lessonHref: "/ai-training/example-track/make-it-prove-it", userName: "Pat Example", title: "My first try", body: "What I tried", linkUrl: null, status: "changes_requested", feedback: "Add the sources you got.", reviewedByName: "Sam Sample", reviewedAt: "2026-11-20T15:00:00Z", createdAt: "2026-11-19T15:00:00Z" },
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
    await waitFor(() => expect(submit).toHaveBeenCalledWith({ lessonId: "l1", title: "", body: "Here is what I did", linkUrl: "" }));
    await waitFor(() => expect(screen.getByText(/your submission was sent for review/)).toBeTruthy());
  });

  it("shows the database's refusal in the dialog", async () => {
    submit.mockResolvedValue({ ok: false, message: "Write a response or add a link." });
    render(<LessonScreen view={view} mine={[]} canEdit />);
    expect(screen.getByRole("link", { name: "Edit" }).getAttribute("href")).toBe("/ai-training/manage/lessons/l1");
    await userEvent.click(screen.getByRole("button", { name: "+ Submit your work" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Submit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Write a response or add a link.");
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
});
