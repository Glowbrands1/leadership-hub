// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeAppTools } from "@/lib/assistant/app-tools";
import { REMINDER_INPUT, isReminderDraft, reminderEvents, reminderRef } from "./reminders";

const ROW = { id: "11111111-1111-1111-1111-111111111111", title: "Order lamps", date: "2026-12-02", start_time: "09:30", visibility: "only_me", mine: true, owner_name: null };

describe("reminders", () => {
  it("become calendar events; a teammate's says who made it and has no delete for the viewer", () => {
    const [own, team] = reminderEvents([ROW, { ...ROW, id: "22222222-2222-2222-2222-222222222222", visibility: "my_team", mine: false, owner_name: "Sam Sample" }]);
    expect(own).toMatchObject({ id: "hub:reminder:11111111-1111-1111-1111-111111111111", kind: "reminder", title: "Order lamps", startTime: "09:30", visibility: "only_me", mine: true, reminderId: ROW.id });
    expect(own.by).toBeUndefined();
    expect(team).toMatchObject({ mine: false, by: "Sam Sample", visibility: "my_team" });
    expect(reminderEvents([{ ...ROW, visibility: "everyone" }, { ...ROW, title: "" }, null])).toEqual([]);
  });
  it("validate what the form and the card send", () => {
    expect(REMINDER_INPUT.safeParse({ title: " Order lamps ", date: "2027-01-20", time: null, visibility: "only_me", ref: "n-abc" }).success).toBe(true);
    expect(REMINDER_INPUT.safeParse({ title: "", date: "2027-01-20", time: null, visibility: "only_me", ref: "n" }).success).toBe(false);
    expect(REMINDER_INPUT.safeParse({ title: "x", date: "2027-01-20", time: "25:00", visibility: "only_me", ref: "n" }).success).toBe(false);
    expect(REMINDER_INPUT.safeParse({ title: "x", date: "2027-01-20", time: null, visibility: "public", ref: "n" }).success).toBe(false);
    expect(reminderRef("toolu_01:AB/c")).toBe("r-toolu_01ABc");
  });
  it("the assistant only DRAFTS a reminder (nothing saved), only_me unless asked", async () => {
    const tools = makeAppTools({} as never);
    const run = tools.draftReminder.execute as (i: unknown, o: unknown) => Promise<unknown>;
    const draft = await run({ title: "Order lamps", date: "2027-01-20" }, { toolCallId: "t", messages: [] });
    expect(draft).toEqual({ status: "draft_not_saved", title: "Order lamps", date: "2027-01-20", time: null, visibility: "only_me" });
    expect(isReminderDraft(draft)).toBe(true);
    expect(await run({ title: "x", date: "2027-02-30" }, { toolCallId: "t", messages: [] })).toMatchObject({ error: expect.stringMatching(/not a real date/) });
    // Never time off; never someone else's calendar (the owner, 26 Nov 2026).
    expect(await run({ title: "My time off", date: "2026-12-24" }, { toolCallId: "t", messages: [] })).toMatchObject({ refused: "time_off" });
    expect(await run({ title: "PTO", date: "2026-12-24" }, { toolCallId: "t", messages: [] })).toMatchObject({ refused: "time_off" });
    expect(await run({ title: "Call the landlord", date: "2026-12-04", forPerson: "Sam" }, { toolCallId: "t", messages: [] })).toMatchObject({ refused: "not_for_others" });
    expect(await run({ title: "Call the landlord", date: "2026-12-04", forPerson: "me" }, { toolCallId: "t", messages: [] })).toMatchObject({ status: "draft_not_saved" });
  });
});
