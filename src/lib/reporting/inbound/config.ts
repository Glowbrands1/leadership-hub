/**
 * Settings for the inbound report route. FAIL CLOSED: if anything required is missing or malformed the whole route answers
 * "not configured" and ingests nothing. Values are never echoed, logged or put in an error.
 *
 * Environment variable NAMES (values live only in Vercel, Sensitive, different per environment):
 *   REPORTING_RESEND_WEBHOOK_SECRET   Resend signing secret ("whsec_..."); several, separated by spaces/commas, during rotation
 *   REPORTING_RESEND_API_KEY          lists and downloads the received attachment
 *   REPORTING_INGEST_DB_URL           postgres URL of the limited reporting_ingest role; must carry sslmode=require or verify-full
 *   REPORTING_FAMILIES_ENABLED        e.g. "comp_report,sales_totals,spa_engagement"
 *   REPORTING_APPROVED_SENDERS            exact sender addresses for Comp Report
 *   REPORTING_SALES_TOTALS_SENDERS        ... for Sales Totals
 *   REPORTING_SPA_ENGAGEMENT_SENDERS      ... for Spa Engagement
 *   REPORTING_EXPECTED_RECIPIENT      optional (fallback A2): ignore mail not addressed to this address
 *   REPORTING_ATTACHMENT_HOSTS        optional strict allow-list of attachment download hosts (exact, or ".suffix"); set it once the real host is known
 *   REPORTING_COMP_REPORT_SUBJECTS       optional, per family (also REPORTING_SALES_TOTALS_SUBJECTS, REPORTING_SPA_ENGAGEMENT_SUBJECTS): comma-separated
 *                                         extra subject fragments (3-80 characters, "contains", case/spacing ignored) ADDED to the built-in ones, never replacing
 *                                         them; an invalid list makes the whole route answer "not configured"
 *   REPORTING_INGEST_DB_CA            optional PEM of the database's certificate authority, if its certificate is not publicly trusted
 */
export type InboundFamily = "comp_report" | "sales_totals" | "spa_engagement";
export const INBOUND_FAMILIES: readonly InboundFamily[] = ["comp_report", "sales_totals", "spa_engagement"];

const SENDER_ENV: Record<InboundFamily, string> = {
  comp_report: "REPORTING_APPROVED_SENDERS",
  sales_totals: "REPORTING_SALES_TOTALS_SENDERS",
  spa_engagement: "REPORTING_SPA_ENGAGEMENT_SENDERS",
};

const SUBJECTS_ENV: Record<InboundFamily, string> = {
  comp_report: "REPORTING_COMP_REPORT_SUBJECTS",
  sales_totals: "REPORTING_SALES_TOTALS_SUBJECTS",
  spa_engagement: "REPORTING_SPA_ENGAGEMENT_SUBJECTS",
};

export interface InboundConfig {
  webhookSecrets: string[];
  resendApiKey: string;
  ingestDbUrl: string;
  families: ReadonlySet<InboundFamily>;
  senders: Record<InboundFamily, ReadonlySet<string>>;
  expectedRecipient: string | null;
  attachmentHosts: string[];
  ingestDbCa: string | null;
  /** Extra subject fragments per family (lower-case, spacing collapsed). Added to the built-in defaults in gates.ts. */
  extraSubjects: Record<InboundFamily, readonly string[]>;
}

/** Comma/semicolon/newline separated fragments; null if any is out of bounds (3-80 characters after trimming, no control characters). */
function parseSubjects(raw: string | undefined): string[] | null {
  const out: string[] = [];
  for (const part of (raw ?? "").split(/[,;\n]/)) {
    if (/[\u0000-\u001f\u007f]/.test(part.replace(/\n/g, ""))) return null;
    const fragment = part.replace(/\s+/g, " ").trim().toLowerCase();
    if (!fragment) continue;
    if (fragment.length < 3 || fragment.length > 80) return null;
    out.push(fragment);
  }
  return out;
}

const list = (raw: string | undefined) => (raw ?? "").split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);

export function loadInboundConfig(env: Record<string, string | undefined>): InboundConfig | null {
  const webhookSecrets = list(env.REPORTING_RESEND_WEBHOOK_SECRET);
  const resendApiKey = (env.REPORTING_RESEND_API_KEY ?? "").trim();
  const ingestDbUrl = (env.REPORTING_INGEST_DB_URL ?? "").trim();
  if (webhookSecrets.length === 0 || resendApiKey.length === 0 || ingestDbUrl.length === 0) return null;
  if (!/^postgres(ql)?:\/\//i.test(ingestDbUrl) || !/[?&]sslmode=(require|verify-full)(&|$)/i.test(ingestDbUrl)) return null;

  const names = list(env.REPORTING_FAMILIES_ENABLED);
  if (names.length === 0) return null;
  const families = new Set<InboundFamily>();
  for (const name of names) {
    if (!(INBOUND_FAMILIES as readonly string[]).includes(name)) return null; // unknown or switched-off family: refuse the whole config
    families.add(name as InboundFamily);
  }
  const senders = {} as Record<InboundFamily, ReadonlySet<string>>;
  for (const family of INBOUND_FAMILIES) {
    const set = new Set(list(env[SENDER_ENV[family]]).map((s) => s.toLowerCase()));
    if (families.has(family) && set.size === 0) return null; // an enabled family with nobody approved is a misconfiguration
    senders[family] = set;
  }
  const recipientRaw = (env.REPORTING_EXPECTED_RECIPIENT ?? "").trim().toLowerCase();
  const ca = (env.REPORTING_INGEST_DB_CA ?? "").trim();
  if (ca && !/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(ca)) return null; // a CA setting that is not a certificate is a misconfiguration
  const attachmentHosts = list(env.REPORTING_ATTACHMENT_HOSTS).map((h) => h.toLowerCase());
  if (attachmentHosts.some((h) => !/^\.?[a-z0-9.-]+\.[a-z]{2,}$/.test(h))) return null;
  const extraSubjects = {} as Record<InboundFamily, readonly string[]>;
  for (const family of INBOUND_FAMILIES) {
    const parsed = parseSubjects(env[SUBJECTS_ENV[family]]);
    if (parsed === null) return null; // a malformed subject list is a misconfiguration, not something to guess around
    extraSubjects[family] = parsed;
  }
  return { webhookSecrets, resendApiKey, ingestDbUrl, families, senders, expectedRecipient: recipientRaw || null, attachmentHosts, ingestDbCa: ca || null, extraSubjects };
}
