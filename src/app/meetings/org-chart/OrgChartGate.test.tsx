import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ORG_ROLES } from "@/lib/data/org";

const allowed = vi.fn();
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/meetings/orgAccess.server", () => ({ canViewOrgChart: () => allowed() }));

import { OrgChartGate } from "./OrgChartGate";

describe("org chart access gate", () => {
  beforeEach(() => allowed.mockReset());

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
    expect(html).toContain("Curt Bowen");
    expect(html).not.toContain("Access restricted");
  });
});
