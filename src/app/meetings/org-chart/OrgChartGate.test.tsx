import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ORG_ROLES } from "@/lib/data/org";

const allowed = vi.fn();
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/meetings/orgAccess.server", () => ({ canViewOrgChart: () => allowed() }));
// The Leadership L10's seats (synthetic): what the Leadership Team diagram reads.
const leadership = vi.fn();
vi.mock("@/lib/meetings/data.server", () => ({
  listMyMeetings: async () => ({ ok: true, meetings: leadership() ? [{ key: "leadership" }] : [] }),
  loadMeeting: async () => ({
    ok: true,
    loaded: {
      version: 1,
      updatedAt: null,
      doc: {
        seats: [
          { id: "r", title: "Example Visionary", name: "Pat Example", responsibilities: ["Example duty"], parentId: null },
          { id: "a", title: "Example Seat A", name: "Sam Sample", responsibilities: [], parentId: "r" },
          { id: "b", title: "Example Seat B", name: "", responsibilities: [], parentId: "r" },
        ],
      },
    },
  }),
}));

import { OrgChartGate } from "./OrgChartGate";

describe("org chart access gate", () => {
  beforeEach(() => {
    allowed.mockReset();
    leadership.mockReturnValue(true);
  });

  it("a person without the role gets the no-access state and the response has no seat names or responsibilities", async () => {
    allowed.mockResolvedValue(false);
    const html = renderToStaticMarkup(await OrgChartGate());
    expect(html).toContain("Access restricted");
    for (const r of ORG_ROLES) {
      if (r.name) expect(html).not.toContain(r.name);
      for (const resp of r.responsibilities ?? []) expect(html).not.toContain(resp);
    }
  });

  it("a person with the role gets the chart", async () => {
    allowed.mockResolvedValue(true);
    const html = renderToStaticMarkup(await OrgChartGate());
    expect(html).toContain("Curran Barrett");
    expect(html).not.toContain("Access restricted");
  });

  it("adds the Leadership Team diagram from the Leadership L10's seats above the company tree, with the edit link", async () => {
    allowed.mockResolvedValue(true);
    const html = renderToStaticMarkup(await OrgChartGate());
    expect(html).toContain("Leadership Team");
    expect(html).toContain("Example Visionary");
    expect(html).toContain("Sam Sample");
    expect(html).toContain(">Open<"); // the seat with no name
    expect(html).toContain('href="/meetings/leadership?view=accountability"');
    // Above the company tree, which is still there.
    expect(html.indexOf("Leadership Team")).toBeLessThan(html.indexOf("Visionary/CEO"));
  });

  it("without the Leadership L10, no Leadership Team section (the company tree stays)", async () => {
    allowed.mockResolvedValue(true);
    leadership.mockReturnValue(false);
    const html = renderToStaticMarkup(await OrgChartGate());
    expect(html).not.toContain("Leadership Team");
    expect(html).toContain("Visionary/CEO");
  });
});
