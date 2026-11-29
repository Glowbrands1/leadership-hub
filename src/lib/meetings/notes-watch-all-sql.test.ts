import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The owner, 28 Nov 2026: "it's just for me. So for the hub people, they should only get notified when they're
 * attendees. But for me, I am the developer. I need to see notifications from everyone, from all meetings".
 *
 * The newest definition of each activity notifier, across every migration, tells the attendees and the holders of
 * notes_watch_all who can open the meeting, and never every hub admin (20261224120000 replaced 20261223120000). The
 * behaviour is checked against a real database by supabase/tests/l10_notes_watch_all_test.sql.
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

describe("only a watcher hears every meeting; other admins hear the meetings they attend", () => {
  it.each(["l10.record_changes_inner", "l10.record_recap"])("%s tells attendees and watchers who can open it, not every hub admin", (name) => {
    const body = latest(name);
    expect(body).toMatch(/role = 'notes_watch_all' and \(w\.expires_at is null or w\.expires_at > now\(\)\)/);
    expect(body).toMatch(/app\.has_role_for\(w\.user_id, l10\.role_for\(p_key\)\)/);
    expect(body).not.toMatch(/hub_admin/);
    expect(body).toMatch(/l10\.user_is_listed\(/);
    expect(body).toMatch(/is distinct from p_actor/);
  });

  it("puts the watchers after the attendees in the recorder, so the per-save cap never crowds an attendee out", () => {
    const body = latest("l10.record_changes_inner");
    expect(body.indexOf("l10.user_is_listed(")).toBeLessThan(body.indexOf("'notes_watch_all'"));
    expect(body).toMatch(/members := members \|\| array\(/);
  });

  it("is a role that grants nothing: not hub_admin, not a meeting_ role", () => {
    const sql = readFileSync(join(DIR, "20261224120000_l10_notes_watch_all.sql"), "utf8");
    expect(sql).toMatch(/insert into app\.roles \(role, description\) values\s+\('notes_watch_all'/);
    expect(latest("app.has_role_for")).not.toMatch(/notes_watch_all/);
  });

  it("leaves a time change for attendees only (asked 27 Nov 2026)", () => {
    expect(latest("l10._notify_schedule_change")).not.toMatch(/notes_watch_all|hub_admin/);
  });
});
