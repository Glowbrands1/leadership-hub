import { Client } from "pg";

/**
 * The only write path: a direct Postgres connection as the limited `reporting_ingest` role (decision D3), calling the one
 * function it may execute. Nothing from the payload or the result is logged; failures carry no message.
 */
export class IngestUnavailableError extends Error {
  constructor() { super("ingest_unavailable"); this.name = "IngestUnavailableError"; }
}

export type IngestFn = (payload: unknown) => Promise<Record<string, unknown>>;

export function createPgIngest(connectionString: string): IngestFn {
  return async (payload) => {
    const client = new Client({ connectionString, connectionTimeoutMillis: 10_000, query_timeout: 45_000, application_name: "hub-reporting-ingest" });
    try {
      await client.connect();
      const result = await client.query("select reporting.ingest_report($1::jsonb) as r", [JSON.stringify(payload)]);
      const row = result.rows[0]?.r;
      if (!row || typeof row !== "object") throw new IngestUnavailableError();
      return row as Record<string, unknown>;
    } catch {
      throw new IngestUnavailableError();
    } finally {
      await client.end().catch(() => undefined);
    }
  };
}
