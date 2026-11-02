import { describe, expect, it } from "vitest";
import { coreToVto } from "./core";

let n = 0;
const id = () => `id${++n}`;

describe("coreToVto: the export's business plan onto the Business Plan", () => {
  it("maps vision, mission, niche, values, marketing and revised; skips empty parts", () => {
    const { patch, summary } = coreToVto(
      {
        revised: "2026-01-15",
        vision: "Example vision",
        mission: "Example mission",
        niche: "",
        values: [{ name: "Example value", desc: "What it means" }, { name: "", desc: "" }],
        marketing: [{ brand: "Example Brand", target: "Example people", differentiators: ["One", "Two", "Three", "Four"], process: "Example process", guarantee: "Example guarantee" }, { target: "no brand" }],
      },
      id,
    );
    expect(patch).toMatchObject({
      vision: "Example vision",
      purpose: "Example mission",
      revised: "2026-01-15",
      coreValues: [{ name: "Example value", desc: "What it means" }],
      brands: [{ brand: "Example Brand", target: "Example people", differentiators: ["One", "Two", "Three", "Four"], process: "Example process", guarantee: "Example guarantee" }],
    });
    expect(patch).not.toHaveProperty("niche");
    expect(summary).toEqual(["Vision", "Mission (purpose)", "Plan revised date", "1 core values", "1 brand card (marketing by brand)"]);
  });
  it("nothing usable changes nothing", () => {
    expect(coreToVto(null, id)).toEqual({ patch: {}, summary: [] });
    expect(coreToVto({ values: [], marketing: "x" }, id)).toEqual({ patch: {}, summary: [] });
  });
});
