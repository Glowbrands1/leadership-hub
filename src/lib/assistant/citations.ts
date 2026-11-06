/** Pure helpers for rendering assistant messages: citations, tool labels, artifacts. */

export interface ReportCitation {
  source: string;
  href: string;
}
export interface WebCitation {
  url: string;
  title: string;
  domain: string;
}
export interface Citations {
  reports: ReportCitation[];
  web: WebCitation[];
}

interface PartLike {
  type: string;
  toolName?: string;
  result?: unknown;
  url?: string;
  title?: string;
  sourceType?: string;
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Only same-app relative links are allowed for report pills. */
export function isInternalHref(href: unknown): href is string {
  return typeof href === "string" && /^\/(?!\/)/.test(href);
}

export function collectCitations(parts: readonly PartLike[]): Citations {
  const reports = new Map<string, ReportCitation>();
  const web = new Map<string, WebCitation>();
  for (const p of parts) {
    if (p.type === "tool-call") {
      const r = p.result as { source?: unknown; href?: unknown } | undefined;
      if (r && typeof r.source === "string" && isInternalHref(r.href)) reports.set(r.source, { source: r.source, href: r.href });
      // web_search results carry urls too; show them as web sources when the model did not emit source parts.
      if (p.toolName === "web_search" && Array.isArray(p.result)) {
        for (const hit of p.result as { url?: string; title?: string | null }[]) {
          if (hit?.url && /^https?:\/\//.test(hit.url) && !web.has(hit.url)) web.set(hit.url, { url: hit.url, title: hit.title ?? domainOf(hit.url), domain: domainOf(hit.url) });
        }
      }
    } else if (p.type === "source" && p.sourceType === "url" && p.url && /^https?:\/\//.test(p.url)) {
      web.set(p.url, { url: p.url, title: p.title || domainOf(p.url), domain: domainOf(p.url) });
    }
  }
  return { reports: [...reports.values()], web: [...web.values()] };
}

/** "Looking at Financials…", "Searching the web…", "Reading example.com…" */
export function toolLabel(toolName: string, args: unknown, done: boolean): string {
  const a = (args ?? {}) as Record<string, unknown>;
  const REPORT: Record<string, string> = {
    getFinancials: "Financials",
    getLeases: "Leases",
    getL10: "L10",
    getHvac: "HVAC",
    getBusinessPlan: "Business Plan",
    getLocations: "Locations",
    getOrgChart: "Org Chart",
  };
  if (toolName === "getSalonReports") {
    const which = a.report === "comp" ? "Comp Report" : a.report === "sales" ? "Sales Totals" : "Reporting";
    return done ? `Looked at ${which}` : `Looking at ${which}…`;
  }
  if (REPORT[toolName]) return done ? `Looked at ${REPORT[toolName]}` : `Looking at ${REPORT[toolName]}…`;
  if (toolName === "web_search") return done ? "Searched the web" : "Searching the web…";
  if (toolName === "web_fetch") {
    const host = typeof a.url === "string" ? domainOf(a.url) : "page";
    return done ? `Read ${host}` : `Reading ${host}…`;
  }
  return done ? "Done" : "Working…";
}

/** An answer is "document-like" when it is long (≥ 25 lines) or holds a big table. */
export const ARTIFACT_MIN_LINES = 25;
export function isArtifactWorthy(text: string): boolean {
  const lines = text.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length >= ARTIFACT_MIN_LINES) return true;
  const tableRows = lines.filter((l) => /^\s*\|.*\|\s*$/.test(l)).length;
  return tableRows >= 12;
}

export function artifactTitle(text: string): string {
  const h = text.match(/^#{1,3}\s+(.+)$/m)?.[1];
  const base = (h ?? text.split("\n").find((l) => l.trim()) ?? "Document").replace(/[#*_`|]/g, "").trim();
  return base.slice(0, 60) || "Document";
}

export function artifactFilename(title: string): string {
  return `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "document"}.md`;
}

export function formatDuration(seconds: number): string {
  if (seconds < 1) return "less than a second";
  return seconds < 60 ? `${Math.round(seconds)}s` : `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
}
