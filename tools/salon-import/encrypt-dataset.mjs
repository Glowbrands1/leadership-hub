// Encrypts data/private/salon-details.json into src/lib/salon/salon-dataset.enc.json
// (the format in src/lib/salon/dataset-crypto.ts), so Marissa's data can ship with
// the Hub without being readable in GitHub or the build.
//
// The key is data/private/salon-data.key (git-ignored), created on first run. The
// same value must be set as SALON_DATA_KEY in Vercel. Never commit or share it.
//
//   node tools/salon-import/encrypt-dataset.mjs
import { createCipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const SOURCE = path.join(ROOT, "data", "private", "salon-details.json");
const KEY_FILE = path.join(ROOT, "data", "private", "salon-data.key");
const OUT = path.join(ROOT, "src", "lib", "salon", "salon-dataset.enc.json");

if (!existsSync(SOURCE)) {
  console.error("Missing data/private/salon-details.json: run tools/salon-import/make_dataset.py first.");
  process.exit(1);
}
if (!existsSync(KEY_FILE)) {
  writeFileSync(KEY_FILE, randomBytes(32).toString("base64") + "\n", { mode: 0o600 });
  console.log("Created a new key in data/private/salon-data.key. Set the same value as SALON_DATA_KEY in Vercel.");
}
const key = Buffer.from(readFileSync(KEY_FILE, "utf8").trim(), "base64");
if (key.length !== 32) throw new Error("data/private/salon-data.key must hold 32 bytes, base64-encoded.");

const json = readFileSync(SOURCE, "utf8");
JSON.parse(json); // refuse to encrypt anything that is not valid JSON
const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", key, iv);
cipher.setAAD(Buffer.from("leadership-hub/salon-dataset/v1"));
const ciphertext = Buffer.concat([cipher.update(gzipSync(Buffer.from(json, "utf8"))), cipher.final()]);
const file = {
  format: "salon-dataset/aes-256-gcm+gzip/v1",
  createdAt: new Date().toISOString(),
  iv: iv.toString("base64"),
  tag: cipher.getAuthTag().toString("base64"),
  ciphertext: ciphertext.toString("base64"),
};
writeFileSync(OUT, JSON.stringify(file) + "\n");
console.log(`wrote ${path.relative(ROOT, OUT)} (${Math.round(ciphertext.length / 1024)} KB encrypted, from ${Math.round(json.length / 1024)} KB)`);
