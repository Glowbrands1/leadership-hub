import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The owner, 28 Nov 2026, of the STC SD L10s in Ask Sunny: "i need to get notification ffom here too so i know they are
 * using it both apps", then "i know im not an attendee for all, i still need to get notified even if im not", "for all".
 *
 * A hub admin opens every meeting but was told only of the meetings she attends. The newest definition of each
 * activity notifier, across every migration, must also list the hub admins (20261223120000). The behaviour is checked
 * against a real database by supabase/tests/l10_admins_hear_every_meeting_test.sql.
 */
const DIR = join(process.cwd(), "supabase/migrations");
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();

/** The body of the last `create [or replace] function <name>(` in migration order, up to its closing `$$;`. */
function latest(name: string): string {
  const head = new RegExp(`create (?:or replace )?function ${name.replace(/\./g, "\\.")}\\(`, "g");
  let found: string | null = null;
  for (const file of files) {
    const sql = readFileSync(join(DIR, file), "utf8");
    for (const m of sql.matchAll(head)) {
      const open = sql.indexOf("$$", m.index!);
      found = sql.slice(m.index!, sql.indexOf("$$;", open + 2) + 3);
    }
  }
  if (!found) throw new Error(`no migration defines ${name}`);
  return found;
}

describe("hub admins hear every meeting's activity, attendee or not", () => {
  it.each(["l10.record_changes_inner", "l10.record_recap"])("%s lists the unexpired hub admins, never the person who acted", (name) => {
    const body = latest(name);
    expect(body).toMatch(/role = 'hub_admin' and \(ah\.expires_at is null or ah\.expires_at > now\(\)\)/);
    expect(body).toMatch(/is distinct from p_actor/);
    // The attendees are still there (role holders and listed members).
    expect(body).toMatch(/l10\.user_is_listed\(/);
  });

  it("puts the admins after the attendees in the recorder, so the per-save cap never crowds an attendee out", () => {
    const body = latest("l10.record_changes_inner");
    expect(body.indexOf("l10.user_is_listed(")).toBeLessThan(body.indexOf("'hub_admin'"));
    expect(body).toMatch(/members := members \|\| array\(/);
    expect(body).toMatch(/not \(x\.user_id = any\(members\)\)/);
  });

  it("leaves a time change for attendees only (asked 27 Nov 2026)", () => {
    expect(latest("l10._notify_schedule_change")).not.toMatch(/hub_admin/);
  });
});
