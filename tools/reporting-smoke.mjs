#!/usr/bin/env node
/**
 * Smoke test for the hub's inbound report webhook. Sends SIGNED SYNTHETIC webhook events (no file, no real data) to a deployment
 * and checks how the route answers. Documented, not run against anything real by the author.
 *
 *   REPORTING_SMOKE_SECRET='whsec_...' node tools/reporting-smoke.mjs https://<deployment>/api/reporting/inbound-email \
 *       [--sender approved@address --subject "Comp Report smoke test"]
 *
 *   REPORTING_SMOKE_SECRET   the signing secret of THIS deployment's webhook (the value of REPORTING_RESEND_WEBHOOK_SECRET).
 *                            Read from the environment only; never printed, never written anywhere.
 *   REPORTING_SMOKE_BYPASS   optional: Vercel "Protection Bypass for Automation" secret, if the Preview is behind Vercel's login.
 *
 * What it proves, in order: only POST is accepted; unsigned, wrongly signed and stale requests get 401; a correctly signed event of
 * another type is acknowledged and ignored (so the secret is right and the route is configured); mail from an unknown sender is
 * ignored; an oversize body is refused. With --sender and --subject it also sends a signed email.received from that sender with a
 * made-up email id: if the sender and subject pass the gates and the settings are right, the route then tries to list attachments at
 * Resend, fails (the id is fake) and answers 503 "list": that is the PASS for this step. It never downloads a file or writes data.
 * Output is only PASS/FAIL lines and fixed words from the route's answers: no secret, no body.
 */
import { createHmac } from "node:crypto";

const url = process.argv[2];
const flag = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const secret = process.env.REPORTING_SMOKE_SECRET ?? "";
if (!url || !/^https?:\/\//.test(url) || !secret) {
  console.error("usage: REPORTING_SMOKE_SECRET=whsec_... node tools/reporting-smoke.mjs <webhook url> [--sender addr --subject text]");
  process.exit(2);
}

const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
const bypass = process.env.REPORTING_SMOKE_BYPASS;

function sign(raw, { id = `msg_smoke_${Date.now()}`, ts = Math.floor(Date.now() / 1000), withKey = key } = {}) {
  return { "svix-id": id, "svix-timestamp": String(ts), "svix-signature": `v1,${createHmac("sha256", withKey).update(`${id}.${ts}.${raw}`).digest("base64")}` };
}
async function post(raw, headers = {}) {
  const res = await fetch(url, { method: "POST", body: raw, headers: { "content-type": "application/json", ...(bypass ? { "x-vercel-protection-bypass": bypass } : {}), ...headers }, redirect: "manual" });
  let body = {};
  try { body = await res.json(); } catch { /* not JSON */ }
  const word = (v) => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : undefined);
  return { status: res.status, error: word(body.error), outcome: word(body.status), reason: word(body.reason), stage: word(body.stage) };
}
const event = (type, data = {}) => JSON.stringify({ type, data });
const received = (from, subject) => event("email.received", { email_id: "em_smoke_synthetic_0001", from, to: ["smoke@example.invalid"], subject, message_id: "<smoke@example.invalid>" });

let failures = 0;
function check(name, ok, got) {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `   (got ${JSON.stringify(got)})`}`);
}

const get = await fetch(url, { headers: bypass ? { "x-vercel-protection-bypass": bypass } : {}, redirect: "manual" });
check("GET is refused (405)", get.status === 405, { status: get.status });

check("unsigned POST is refused (401)", (await post(event("email.delivered"))).status === 401, null);
const raw = event("email.delivered");
check("wrongly signed POST is refused (401)", (await post(raw, sign(raw, { withKey: Buffer.from("not-the-secret") }))).status === 401, null);
const stale = event("email.delivered");
check("stale timestamp is refused (401)", (await post(stale, sign(stale, { ts: Math.floor(Date.now() / 1000) - 3600 }))).status === 401, null);

const ack = await post(raw, sign(raw));
if (ack.status === 503) console.log("NOTE  the route answered 'not configured': one of the REPORTING_* variables is missing or malformed on this deployment");
if (ack.status === 401) console.log("NOTE  the signature was refused: REPORTING_SMOKE_SECRET is not this deployment's REPORTING_RESEND_WEBHOOK_SECRET");
check("signed event of another type is acknowledged and ignored", ack.status === 200 && ack.outcome === "ignored" && ack.reason === "event_type", ack);

const stranger = received("stranger@example.invalid", "Comp Report smoke test");
const strange = await post(stranger, sign(stranger));
check("mail from an unknown sender is ignored", strange.status === 200 && strange.outcome === "ignored", strange);

const big = JSON.stringify({ type: "email.received", data: { pad: "x".repeat(300_000) } });
check("oversize body is refused (413)", (await post(big, sign(big))).status === 413, null);

const sender = flag("--sender");
const subject = flag("--subject");
if (sender && subject) {
  const body = received(sender, subject);
  const out = await post(body, sign(body));
  if (out.status === 200 && out.outcome === "ignored") console.log(`NOTE  the gates ignored this mail (${out.reason}): check the sender address, the subject words and REPORTING_FAMILIES_ENABLED`);
  check("approved sender and subject pass the gates (the fake email id then fails at Resend: 503 list)", out.status === 503 && out.stage === "list", out);
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
