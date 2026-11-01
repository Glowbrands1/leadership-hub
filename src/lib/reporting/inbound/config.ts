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
 */
export type InboundFamily = "comp_report" | "sales_totals" | "spa_engagement";
export const INBOUND_FAMILIES: readonly InboundFamily[] = ["comp_report", "sales_totals", "spa_engagement"];

const SENDER_ENV: Record<InboundFamily, string> = {
  comp_report: "REPORTING_APPROVED_SENDERS",
  sales_totals: "REPORTING_SALES_TOTALS_SENDERS",
  spa_engagement: "REPORTING_SPA_ENGAGEMENT_SENDERS",
};

export interface InboundConfig {
  webhookSecrets: string[];
  resendApiKey: string;
  ingestDbUrl: string;
  families: ReadonlySet<InboundFamily>;
  senders: Record<InboundFamily, ReadonlySet<string>>;
  expectedRecipient: string | null;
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
  return { webhookSecrets, resendApiKey, ingestDbUrl, families, senders, expectedRecipient: recipientRaw || null };
}
