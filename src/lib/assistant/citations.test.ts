import { describe, expect, it } from "vitest";
import { artifactFilename, artifactTitle, wordDocument, cellText, collectCitations, flattenRow, humanKey, domainOf, formatDuration, isArtifactWorthy, isInternalHref, toolLabel } from "./citations";
import { suggestionsFor } from "./suggestions";

describe("collectCitations", () => {
  it("dedupes report sources from tool results and keeps only internal hrefs", () => {
    const r = { source: "Leases · All locations", href: "/leases" };
    const c = collectCitations([
      { type: "tool-call", toolName: "getLeases", result: r },
      { type: "tool-call", toolName: "getLeases", result: r },
      { type: "tool-call", toolName: "getL10", result: { source: "Evil", href: "https://evil.test" } },
    ]);
    expect(c.reports).toEqual([{ ...r, data: undefined, sample: false }]);
  });

  it("keeps what the tool returned and marks demo data as sample", () => {
    const c = collectCitations([
      { type: "tool-call", toolName: "getL10", result: { source: "L10 · Rocks", href: "/l10", data: { note: "Mock data as of 2026-07-26", rocks: [] } } },
      { type: "tool-call", toolName: "getSalonReports", result: { source: "Reporting · Sales Totals, 2026-11-05", href: "/reporting?tab=sales", data: { note: "Real figures" } } },
    ]);
    expect(c.reports.map((x) => x.sample)).toEqual([true, false]);
    expect(c.reports[0].data).toMatchObject({ rocks: [] });
  });

  it("collects web sources with domain and ignores non-http urls", () => {
    const c = collectCitations([
      { type: "source", sourceType: "url", url: "https://www.example.com/a", title: "A" },
      { type: "source", sourceType: "url", url: "javascript:alert(1)", title: "x" },
      { type: "tool-call", toolName: "web_search", result: [{ url: "https://news.test/x", title: null }] },
    ]);
    expect(c.web.map((w) => w.domain)).toEqual(["example.com", "news.test"]);
  });
});

describe("labels and artifacts", () => {
  it("tool chips", () => {
    expect(toolLabel("getSalonDetails", {}, false)).toBe("Looking at Salon Details…");
    expect(toolLabel("getMeetingRecaps", {}, true)).toBe("Looked at past meetings");
    expect(toolLabel("getSalonReports", { report: "comp" }, true)).toBe("Looked at Comp Report");
    expect(toolLabel("web_search", {}, false)).toBe("Searching the web…");
    expect(toolLabel("web_fetch", { url: "https://www.icsc.org/x" }, false)).toBe("Reading icsc.org…");
    expect(toolLabel("web_fetch", { url: "https://www.icsc.org/x" }, true)).toBe("Read icsc.org");
  });

  it("detects documents by length and big tables", () => {
    expect(isArtifactWorthy("short answer")).toBe(false);
    expect(isArtifactWorthy(Array.from({ length: 25 }, (_, i) => `line ${i}`).join("\n"))).toBe(true);
    expect(isArtifactWorthy(Array.from({ length: 12 }, (_, i) => `| a${i} | b |`).join("\n"))).toBe(true);
    expect(isArtifactWorthy(Array.from({ length: 24 }, (_, i) => `line ${i}`).join("\n"))).toBe(false);
  });

  it("titles and filenames", () => {
    expect(artifactTitle("## Lease renewal plan\nbody")).toBe("Lease renewal plan");
    expect(artifactFilename("Lease renewal plan!")).toBe("lease-renewal-plan.md");
    expect(artifactFilename("")).toBe("document.md");
    expect(artifactFilename("Q4 Leadership Focus", "doc")).toBe("q4-leadership-focus.doc");
    const doc = wordDocument("A <b> & C", "<h1>Hi</h1>");
    expect(doc).toContain("<title>A &lt;b&gt; &amp; C</title>");
    expect(doc).toContain("<body><h1>Hi</h1></body>");
    expect(toolLabel("code_execution", {}, true)).toBe("Worked through the results");
  });

  it("helpers", () => {
    expect(domainOf("https://www.a.com/x")).toBe("a.com");
    expect(isInternalHref("//evil.com")).toBe(false);
    expect(isInternalHref("/leases?x=1")).toBe(true);
    expect(formatDuration(0.2)).toBe("less than a second");
    expect(formatDuration(75)).toBe("1m 15s");
  });

  it("suggestions: three per route, longest prefix wins", () => {
    for (const p of ["/", "/l10", "/business-plan", "/org-chart", "/salon", "/leases", "/financials", "/unknown"]) expect(suggestionsFor(p)).toHaveLength(3);
    expect(suggestionsFor("/leases")[0]).toBe("Which leases have notice dates in the next 60 days?");
    expect(suggestionsFor("/leases")[1]).toBe("How should we approach a renewal negotiation in a soft retail market?");
  });
});

describe("source viewer helpers", () => {
  it("humanKey", () => {
    expect(humanKey("daysToNotice")).toBe("Days to notice");
    expect(humanKey("salon_code")).toBe("Salon code");
    expect(humanKey("ppta")).toBe("PPTA");
  });
  it("cellText", () => {
    expect(cellText(null)).toBe("—");
    expect(cellText(true)).toBe("Yes");
    expect(cellText(12345)).toBe("12,345");
    expect(cellText(0.123456)).toBe("0.1235");
    expect(cellText(["a", "b"])).toBe("a, b");
  });
  it("flattenRow lifts one level of nesting into columns", () => {
    expect(flattenRow({ salon: "A", values: { "Grand Total · MTD": "$1.00" } })).toEqual({ Salon: "A", "Values · Grand Total · MTD": "$1.00" });
  });
});
