// Encrypts the Salon Details dataset for the Hub (format: src/lib/salon/dataset-crypto.ts).
// Needs only the PUBLIC key, which is safe to keep in the repository; the private key
// that opens the result lives only in Vercel as SALON_DATA_PRIVATE_KEY.
//
//   node tools/salon-import/encrypt-dataset.mjs --fingerprint HEX
//   node tools/salon-import/encrypt-dataset.mjs --public-key FILE --in FILE --out FILE
//
// --fingerprint is the value the key generator page showed: the script stops without
// writing anything if the public key does not match it. The "content" checksum it prints
// is the one a deployment logs when it opens the file ("[salon] encrypted dataset opened").
import { constants, createCipheriv, createHash, createPublicKey, publicEncrypt, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const raw = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const arg = (name, fallback) => (raw(name) ? path.resolve(raw(name)) : fallback);
const EXPECTED = raw("--fingerprint")?.trim().toLowerCase();
const PUBLIC_KEY = arg("--public-key", path.join(ROOT, "tools", "salon-import", "salon-data-public-key.txt"));
const SOURCE = arg("--in", path.join(ROOT, "data", "private", "salon-details.json"));
const OUT = arg("--out", path.join(ROOT, "src", "lib", "salon", "salon-dataset.enc.json"));
const FORMAT = "salon-dataset/rsa-oaep-256+aes-256-gcm+gzip/v2";
const AAD = "leadership-hub/salon-dataset/v2";

for (const [what, file] of [["public key", PUBLIC_KEY], ["dataset", SOURCE]]) {
  if (!existsSync(file)) {
    console.error(`Missing ${what}: ${path.relative(ROOT, file)}`);
    process.exit(1);
  }
}
const text = readFileSync(PUBLIC_KEY, "utf8").trim();
const publicKey = text.includes("BEGIN") ? createPublicKey(text) : createPublicKey({ key: Buffer.from(text, "base64"), format: "der", type: "spki" });
const keyId = createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("hex").slice(0, 16);
if (publicKey.asymmetricKeyType !== "rsa" || publicKey.asymmetricKeyDetails.modulusLength < 3072) {
  console.error("The public key must be an RSA key of at least 3072 bits.");
  process.exit(1);
}
if (EXPECTED && EXPECTED !== keyId) {
  console.error(`Fingerprint mismatch: the public key is ${keyId}, expected ${EXPECTED}. Nothing written.`);
  process.exit(1);
}

const json = readFileSync(SOURCE, "utf8");
JSON.parse(json); // refuse to encrypt anything that is not valid JSON
const dataKey = randomBytes(32);
const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", dataKey, iv);
cipher.setAAD(Buffer.from(`${AAD}:${keyId}`));
const ciphertext = Buffer.concat([cipher.update(gzipSync(Buffer.from(json, "utf8"))), cipher.final()]);
const file = {
  format: FORMAT,
  createdAt: new Date().toISOString(),
  keyId,
  wrappedKey: publicEncrypt({ key: publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, dataKey).toString("base64"),
  iv: iv.toString("base64"),
  tag: cipher.getAuthTag().toString("base64"),
  ciphertext: ciphertext.toString("base64"),
};
writeFileSync(OUT, JSON.stringify(file) + "\n");
const content = createHash("sha256").update(json, "utf8").digest("hex").slice(0, 16);
console.log(`wrote ${path.relative(ROOT, OUT)} for key ${keyId}${EXPECTED ? " (matches the fingerprint)" : ""}, content ${content} (${Math.round(ciphertext.length / 1024)} KB encrypted)`);
