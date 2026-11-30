import { createHash, timingSafeEqual } from "node:crypto";
import { parseImportFiles, type ImportTable, type ParsedImport } from "./import";

/**
 * RECEIVING AN AI TRAINING CHANGE PUBLISHED FROM ASK SUNNY OR ASK BUBBLES ("Also publish to Leadership Hub").
 *
 * The same request their own receivers take (src/lib/ai-training/sync-receive.ts there): `Authorization: Bearer <key>`
 * and a JSON body { actorEmail, tracks, modules, lessons, content_pages } in the importer's column names. Checked here,
 * in order, before anything is written: sync is set up (else 404, as if the route did not exist), the shared key
 * matches, the size, the JSON, and the importer's own validation. Then ONE database call
 * (public.ai_training_sync_receive) checks that the editor is an AI Training editor in the Hub, refuses a name clash
 * before writing, and writes parents before children, all or nothing. Pure apart from the injected call, so it is
 * tested without Next or a database.
 */

export const MIN_SYNC_KEY_LENGTH = 24;
export const MAX_SYNC_BYTES = 1_000_000;

export interface SyncReceiveConfig {
  key: string;
}

type Env = Record<string, string | undefined>;

/**
 * Null (the receiver is off: 404) unless the shared key is long enough and the Hub can reach its database
 * (`storeReady`, from sync-store.server.ts: the one file here that reads the service key).
 */
export function syncReceiveConfig(env: Env, storeReady: boolean): SyncReceiveConfig | null {
  const key = (env.AI_TRAINING_SYNC_KEY ?? "").trim();
  if (key.length < MIN_SYNC_KEY_LENGTH || !storeReady) return null;
  return { key };
}

/** What the database function answers. */
export type StoreResult = { ok: true; counts: Record<ImportTable, number> } | { ok: false; status: number; error: string };

export interface ReceiveDeps {
  config: SyncReceiveConfig | null;
  /** public.ai_training_sync_receive, as the service role. */
  store: (actorEmail: string, bundle: Pick<ParsedImport, ImportTable>) => Promise<StoreResult>;
}

export type ReceiveResult =
  | { status: 200; body: { ok: true; counts: Record<ImportTable, number> } }
  | { status: 400 | 401 | 403 | 404 | 409 | 413 | 500; body: { error: string } };

const digest = (value: string) => createHash("sha256").update(value).digest();

function keyMatches(headers: Headers, key: string): boolean {
  const presented = /^Bearer\s+(.+)$/i.exec(headers.get("authorization") ?? "")?.[1]?.trim() ?? "";
  // Comparing fixed-length digests keeps the comparison constant-time whatever was presented.
  return presented.length > 0 && timingSafeEqual(digest(presented), digest(key));
}

const refuse = (status: 400 | 401 | 403 | 404 | 409 | 413 | 500, error: string): ReceiveResult => ({ status, body: { error } });

export async function receiveSync(req: { headers: Headers; text(): Promise<string> }, deps: ReceiveDeps): Promise<ReceiveResult> {
  if (!deps.config) return refuse(404, "not found");
  if (!keyMatches(req.headers, deps.config.key)) return refuse(401, "the sync key was not accepted");

  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_SYNC_BYTES) return refuse(413, "the change is too large to publish");
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return refuse(400, "the change could not be read");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return refuse(400, "the change could not be read");

  const actor = (payload as { actorEmail?: unknown }).actorEmail;
  const email = typeof actor === "string" ? actor.trim().toLowerCase() : "";
  if (!email || !email.includes("@") || email.length > 320) return refuse(403, "you are not an AI Training editor in the Leadership Hub");

  const parsed = parseImportFiles([{ name: "sync.json", text }]);
  if (parsed.problems.length) return refuse(400, parsed.problems.join(" "));

  let stored: StoreResult;
  try {
    stored = await deps.store(email, { tracks: parsed.tracks, modules: parsed.modules, lessons: parsed.lessons, pages: parsed.pages });
  } catch {
    return refuse(500, "the change could not be saved there");
  }
  if (!stored.ok) {
    const status = ([400, 403, 409] as const).find((s) => s === stored.status) ?? 500;
    return refuse(status, stored.error || "the change could not be saved there");
  }
  return { status: 200, body: { ok: true, counts: stored.counts } };
}
