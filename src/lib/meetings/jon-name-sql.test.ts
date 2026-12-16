import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { FULL_NAMES } from "./config";

/** Jon's name on the Maintenance L10 matches their Hub account (Pau, 17 Dec 2026), and nothing else on the page changes. */
const body = readFileSync(join(process.cwd(), "supabase/migrations/20270109120000_l10_jon_baumgartner.sql"), "utf8").replace(/^--.*$/gm, "");

it("keeps the current version in history, then changes only that scorecard owner and that attendee", () => {
  expect(FULL_NAMES.Jon).toBe("Jon Baumgartner");
  expect(body.indexOf("insert into l10.meeting_state_history")).toBeGreaterThan(-1);
  expect(body.indexOf("insert into l10.meeting_state_history")).toBeLessThan(body.indexOf("update l10.meeting_state"));
  expect([...body.matchAll(/update l10\.meeting_state\b[\s\S]*?where ([^;]+);/g)].map((m) => m[1].trim())).toEqual(["meeting_key = 'maintenance'"]);
  expect(body.match(/set data = .*/g)).toEqual([`set data = jsonb_set(cur.data, array['scorecard', idx::text, 'owner'], '"Jon Baumgartner"'::jsonb, false),`]);
  expect(body.match(/delete from [^;]+;/g)).toEqual(["delete from l10.meeting_members where meeting_key = 'maintenance' and name = 'Jon Baumgarner';"]);
});
