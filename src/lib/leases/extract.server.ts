import "server-only";

import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import type { LeaseBookData } from "../data/lease-book";
import { MODELS } from "../assistant/config";
import {
  SYNC_FIELDS,
  SYNC_FIELD_KEYS,
  currentValue,
  type RawChange,
} from "./sync";

/**
 * Reads one signed lease document with Claude and lists what it changes in the BCS Lease Book for that store. Runs on
 * the server only, after a hub admin uploads the document; the result is a PROPOSAL that an admin reviews before
 * anything on the page changes. The larger model is used because these are legal dates and amounts, often scanned.
 */
export const EXTRACT_MODEL = MODELS.deep;

const changeSchema = z.object({
  field: z.enum(SYNC_FIELD_KEYS as [string, ...string[]]),
  value: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .describe(
      "New value for text, number and date fields. Dates as YYYY-MM-DD. Numbers without $ or commas.",
    ),
  options: z
    .array(
      z.object({
        start: z.string(),
        end: z.string(),
        rentPerSqFt: z.number(),
        monthlyRent: z.number(),
        note: z.string().nullable().optional(),
      }),
    )
    .nullable()
    .optional()
    .describe(
      "Only for field 'options': the COMPLETE list of renewal options still remaining after this document, soonest first.",
    ),
  step: z
    .object({
      date: z.string(),
      rentPerSqFt: z.number(),
      monthlyRent: z.number(),
    })
    .nullable()
    .optional()
    .describe(
      "Only for field 'step': the next scheduled base-rent increase within the current term, or null if none remains.",
    ),
  page: z
    .string()
    .describe("Where the new value is in the document, e.g. 'p.2 §3'."),
  reason: z
    .string()
    .describe(
      "One sentence: what the document says and why it changes the dashboard.",
    ),
});

export const extractionSchema = z.object({
  documentKind: z
    .string()
    .describe(
      "What this document is, e.g. 'First Amendment', 'Lease renewal', 'Estoppel letter'.",
    ),
  summary: z
    .string()
    .describe(
      "Two or three plain sentences on what this document does to the lease.",
    ),
  changes: z
    .array(changeSchema)
    .describe(
      "Only fields this document changes from the current dashboard values. Empty if nothing changes.",
    ),
});

export type Extraction = {
  documentKind: string;
  summary: string;
  changes: RawChange[];
};

export function extractionPrompt(
  book: LeaseBookData,
  store: string,
  documentName: string,
  today: string,
): string {
  const s = book.stores[store];
  const current = Object.fromEntries(
    SYNC_FIELD_KEYS.map((f) => [f, currentValue(book, store, f)]),
  );
  const fields = SYNC_FIELD_KEYS.map(
    (f) => `- ${f}: ${SYNC_FIELDS[f].label}`,
  ).join("\n");
  return `You are updating a lease dashboard for Buff City Soap's ${s.name} store (${s.city}, ${s.center}) from a signed lease document.

Today is ${today}. The attached PDF is "${documentName}". It may be the original lease, an amendment, extension, renewal, commencement letter, estoppel, assignment or something else. Many pages are scans: read them carefully.

The dashboard's CURRENT values for this store (JSON; options use s=start, e=end, psf=$/sf/yr, mo=$/month):
${JSON.stringify(current, null, 1)}

Fields you may change:
${fields}

Rules:
- Report ONLY fields whose correct value, after this document, differs from the current value. If the document confirms the current values or does not touch these fields, return an empty changes list.
- Later documents override earlier ones. Use the state of the lease after this document as of today.
- "mo" and "psf" are the base rent in effect today (${today}); "step" is the next scheduled base-rent increase inside the current term.
- "options" must be the full list of renewal options still remaining (not yet started), soonest first, each with its own rent.
- "noticeDeadline" is the last day to give notice to exercise the next option. Leave it out if it simply follows from the term end and notice period.
- Never guess. If a value is unclear or illegible, leave the field out and say so in the summary.
- Dates as YYYY-MM-DD; amounts as plain numbers.`;
}

/** Calls Claude with the PDF. Throws if the AI service is not configured or the call fails. */
export async function extractLeaseChanges(input: {
  book: LeaseBookData;
  store: string;
  documentName: string;
  pdf: Uint8Array;
  today: string;
}): Promise<Extraction> {
  const gatewayKey = process.env.AI_GATEWAY_API_KEY;
  if (!process.env.ANTHROPIC_API_KEY && !gatewayKey)
    throw new Error("not_configured");
  const model = gatewayKey
    ? `anthropic/${EXTRACT_MODEL}`
    : anthropic(EXTRACT_MODEL);
  const { output } = await generateText({
    model,
    output: Output.object({ schema: extractionSchema }),
    maxOutputTokens: 8000,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "file",
            mediaType: "application/pdf",
            data: input.pdf,
            filename: input.documentName,
          },
          {
            type: "text",
            text: extractionPrompt(
              input.book,
              input.store,
              input.documentName,
              input.today,
            ),
          },
        ],
      },
    ],
  });
  return output as Extraction;
}
