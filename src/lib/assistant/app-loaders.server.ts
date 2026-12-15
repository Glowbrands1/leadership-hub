import "server-only";

import { cookies } from "next/headers";
import { listMeetingPeople, listMyMeetings, listRecaps, loadMeeting } from "@/lib/meetings/data.server";
import { loadSalonDataset } from "@/lib/salon/data.server";
import { GATE_COOKIE, salonAccess } from "@/lib/salon/gate.server";
import { loadTracker } from "@/lib/tracker/data.server";
import { loadMyCalendar, loadMySchedules } from "@/lib/calendar/data.server";
import { loadCatalog, loadLesson, loadMySubmissions, loadPages, loadReviewList } from "@/lib/ai-training/data.server";
import { hubToday, loadAssignmentTracker } from "@/lib/ai-training/assignments.server";
import { loadRemoteReviewList } from "@/lib/ai-training/remote.server";
import type { AppLoaders } from "./app-tools";

/**
 * The real loaders behind the assistant's app tools: exactly the functions the pages call, as the signed-in person.
 * Read functions only; nothing here can save.
 */
export const appLoaders: AppLoaders = {
  listMeetings: listMyMeetings,
  listMeetingPeople,
  loadMeeting,
  listRecaps,
  loadSalons: async () => {
    // The same password check and database role as the Salon Details page.
    const access = salonAccess(process.env, (await cookies()).get(GATE_COOKIE)?.value);
    if (access.status === "locked") return { ok: false, reason: "Salon Details is locked for this person: unlock it on the Salon Details page first." };
    if (access.status !== "open") return { ok: false, reason: access.reason };
    const result = await loadSalonDataset();
    if (result.status === "ok") return { ok: true, data: result.data };
    if (result.status === "forbidden" || result.status === "signin") return { ok: false, reason: "This person's account does not have access to Salon Details." };
    return { ok: false, reason: "Salon Details could not be loaded just now." };
  },
  loadCalendar: async (from, to) => {
    const res = await loadMyCalendar(from, to);
    return res.ok ? res : { ok: false, reason: res.reason };
  },
  loadMeetingSchedules: async () => {
    const res = await loadMySchedules();
    return res.ok ? { ok: true, meetings: res.meetings } : { ok: false, reason: res.reason };
  },
  loadTracker: async () => {
    const res = await loadTracker();
    return res.ok ? { ok: true, doc: res.loaded.doc, updatedAt: res.loaded.updatedAt } : { ok: false, reason: res.reason };
  },
  // The AI Training pages' own readers: the database shows each person what their page shows them.
  loadAiTraining: async () => {
    const [catalog, pages, mine] = await Promise.all([loadCatalog(), loadPages(), loadMySubmissions()]);
    if (!catalog.ok) return { ok: false, reason: catalog.reason };
    // An editor's review list is Manage training's: the Hub's own and Ask Sunny's / Ask Bubbles' (read live from them).
    const [review, remote] = catalog.value.canEdit ? await Promise.all([loadReviewList("all"), loadRemoteReviewList("all")]) : [null, null];
    const everyone = review?.ok ? [...review.value, ...(remote?.submissions ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : null;
    return { ok: true, catalog: catalog.value, pages: pages.ok ? pages.value : [], mine: mine.ok ? mine.value : [], review: everyone, remoteProblems: remote?.problems ?? [] };
  },
  // The Assignments tab's own reader: the database refuses anyone who is not an AI Training editor.
  loadAiAssignments: async () => {
    const res = await loadAssignmentTracker();
    return res.ok ? { ok: true, tracker: res.value, today: hubToday() } : { ok: false, reason: res.reason };
  },
  loadAiTrainingLesson: async (trackSlug, slug) => {
    const res = await loadLesson(trackSlug, slug);
    return res.ok ? { ok: true, view: res.value } : { ok: false, reason: res.reason };
  },
};
