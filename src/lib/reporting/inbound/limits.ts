/** Hard limits of the inbound report route. Named constants, one place, each with its reason. */

/** The webhook body is metadata only (no file); anything bigger is not from Resend. */
export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;
/** A report workbook is small; Sunny's cap is 50 MB, the hub is stricter. */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
/** Svix/Standard Webhooks timestamp tolerance, both directions. */
export const TIMESTAMP_TOLERANCE_SECONDS = 5 * 60;
/** Hard time budget for parsing one file; the route's maxDuration is 60 s. */
export const PARSE_TIME_BUDGET_MS = 40_000;
/** Network time budget for each call to Resend. */
export const RESEND_CALL_TIMEOUT_MS = 20_000;

/** Zip-bomb guard, read from the archive's central directory BEFORE anything is inflated. */
export interface ArchiveLimits {
  maxEntries: number;
  maxEntryUncompressedBytes: number;
  maxTotalUncompressedBytes: number;
  /** Compression ratio above which an entry larger than `ratioFloorBytes` is refused. */
  maxRatio: number;
  ratioFloorBytes: number;
  maxWorksheets: number;
}
export const DEFAULT_ARCHIVE_LIMITS: ArchiveLimits = {
  maxEntries: 500,
  maxEntryUncompressedBytes: 64 * 1024 * 1024,
  maxTotalUncompressedBytes: 160 * 1024 * 1024,
  maxRatio: 100,
  ratioFloorBytes: 1024 * 1024,
  maxWorksheets: 40,
};
