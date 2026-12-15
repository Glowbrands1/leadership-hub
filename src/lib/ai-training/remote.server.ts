import "server-only";

import { fixtureMode } from "@/lib/meetings/data.server";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";
import { viewerCanEditTraining, type Write } from "./data.server";
import { listRemoteSubmissions, listRemoteSubmitters, openRemoteFile, remoteConfig, reviewRemoteSubmission, type RemoteApp, type RemoteSubmitter, type Reviewer } from "./remote";
import type { SubmissionStatus, TrainingSubmission } from "./types";

/**
 * The Hub's side of reviewing Ask Sunny / Ask Bubbles work (src/lib/ai-training/remote.ts). Only for someone the Hub's
 * own database says can edit AI Training; the app then checks them again against its own editor list, by the email
 * they signed in to the Hub with. Off in fixture mode and whenever AI_TRAINING_REVIEW_KEY or the apps' addresses are unset.
 */

async function reviewer(): Promise<Reviewer | null> {
  if (fixtureMode() || !remoteConfig(process.env)) return null;
  if (!(await viewerCanEditTraining())) return null;
  const config = supabaseConfig(process.env);
  if (!config) return null;
  const { data } = await (await createRequestClient(config)).auth.getUser();
  const email = data.user?.email?.trim().toLowerCase();
  if (!email) return null;
  const meta = data.user?.user_metadata as Record<string, unknown> | undefined;
  const full = typeof meta?.full_name === "string" ? meta.full_name.trim() : typeof meta?.name === "string" ? meta.name.trim() : "";
  return { email, name: (full || email).slice(0, 120) };
}

/** Ask Sunny's and Ask Bubbles' submissions for the review list, and a note for each app that could not be read. */
export async function loadRemoteReviewList(status: SubmissionStatus | "all"): Promise<{ submissions: TrainingSubmission[]; problems: string[] }> {
  const who = await reviewer();
  if (!who) return { submissions: [], problems: [] };
  return listRemoteSubmissions(remoteConfig(process.env), who, status);
}

export async function reviewRemote(input: { app: RemoteApp; id: string; status: SubmissionStatus; feedback: string }): Promise<Write> {
  const who = await reviewer();
  if (!who) return { ok: false, message: "Only an AI Training editor can do that." };
  const reply = await reviewRemoteSubmission(remoteConfig(process.env), who, input);
  return reply.ok ? { ok: true, value: undefined } : { ok: false, message: reply.message };
}

export async function openRemote(input: { app: RemoteApp; submissionId: string; path: string }): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const who = await reviewer();
  if (!who) return { ok: false, message: "Only an AI Training reviewer can open this file." };
  const reply = await openRemoteFile(remoteConfig(process.env), who, input);
  return reply.ok ? { ok: true, url: reply.value } : { ok: false, message: reply.message };
}

/** Who sent work in Ask Sunny and Ask Bubbles, for the Assignments grid (editors only; nothing otherwise). */
export async function loadRemoteSubmitters(since: string): Promise<{ rows: RemoteSubmitter[]; unreachable: string[] }> {
  const who = await reviewer();
  if (!who) return { rows: [], unreachable: [] };
  return listRemoteSubmitters(remoteConfig(process.env), who, since);
}
