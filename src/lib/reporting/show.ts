/** Switches for the Reporting tab. Pure, so the page, the navigation and the tests agree. */
type Env = Record<string, string | undefined>;

/** REPORTING_SHOW=on shows Reporting. Anything else (unset, "off", a typo) shows nothing: the hub ingests but displays nothing. */
export function reportingShow(env: Env): boolean {
  return env.REPORTING_SHOW === "on";
}

/** Synthetic fixture data for browser checks. Only when asked for, and NEVER on a production deployment. */
export function reportingFixtureMode(env: Env): boolean {
  return env.REPORTING_DATA_SOURCE === "fixture" && env.VERCEL_ENV !== "production";
}
