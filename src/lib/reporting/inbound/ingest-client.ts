import { Client } from "pg";

/**
 * The only write path: a direct Postgres connection as the limited `reporting_ingest` role (decision D3), calling the one
 * function it may execute. ONE short-lived connection per request (opened on first use, closed in `close()`, which the caller
 * runs in a finally). TLS is always verified (rejectUnauthorized), against the system roots or the CA in REPORTING_INGEST_DB_CA.
 * Nothing from the payload, the result or the connection string is logged or put in an error: failures carry no message.
 */
export class IngestUnavailableError extends Error {
  constructor() { super("ingest_unavailable"); this.name = "IngestUnavailableError"; }
}

export interface IngestSession {
  ingest(payload: unknown): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}
export type IngestFn = IngestSession["ingest"];

/** The connection settings, parsed here so TLS verification cannot be weakened by anything in the URL. */
export function connectionConfig(connectionString: string, ca: string | null) {
  const url = new URL(connectionString);
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new IngestUnavailableError();
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 5432,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres",
    ssl: ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true },
    connectionTimeoutMillis: 10_000,
    query_timeout: 45_000,
    statement_timeout: 45_000,
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 30_000,
    application_name: "hub-reporting-ingest",
  };
}

export function createPgIngest(connectionString: string, ca: string | null = null): IngestSession {
  let client: Client | null = null;
  return {
    async ingest(payload) {
      try {
        if (!client) {
          client = new Client(connectionConfig(connectionString, ca));
          client.on("error", () => undefined); // an error event must never surface a message
          await client.connect();
        }
        const result = await client.query("select reporting.ingest_report($1::jsonb) as r", [JSON.stringify(payload)]);
        const row = result.rows[0]?.r;
        if (!row || typeof row !== "object") throw new IngestUnavailableError();
        return row as Record<string, unknown>;
      } catch {
        throw new IngestUnavailableError();
      }
    },
    async close() {
      const open = client;
      client = null;
      if (open) await open.end().catch(() => undefined);
    },
  };
}
