import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * Encrypted form of the Salon Details dataset, so it can ship in the repository
 * and the build without being readable: gzip, then AES-256-GCM. The key
 * (SALON_DATA_KEY, 32 bytes in base64) lives only in Vercel and in the
 * git-ignored data/private folder. tools/salon-import/encrypt-dataset.mjs writes
 * the same format.
 */
export const FORMAT = "salon-dataset/aes-256-gcm+gzip/v1";
const AAD = Buffer.from("leadership-hub/salon-dataset/v1");

export interface EncryptedDataset {
  format: string;
  createdAt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

function keyBytes(key: string): Buffer {
  const k = Buffer.from(key.trim(), "base64");
  if (k.length !== 32) throw new Error("SALON_DATA_KEY must be 32 bytes, base64-encoded.");
  return k;
}

export function decryptDataset(file: EncryptedDataset, key: string): string {
  if (file.format !== FORMAT) throw new Error(`Unsupported dataset format: ${file.format}`);
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(key), Buffer.from(file.iv, "base64"));
  decipher.setAAD(AAD);
  decipher.setAuthTag(Buffer.from(file.tag, "base64"));
  const zipped = Buffer.concat([decipher.update(Buffer.from(file.ciphertext, "base64")), decipher.final()]);
  return gunzipSync(zipped).toString("utf8");
}

export function encryptDataset(json: string, key: string, createdAt = new Date().toISOString()): EncryptedDataset {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(key), iv);
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(gzipSync(Buffer.from(json, "utf8"))), cipher.final()]);
  return { format: FORMAT, createdAt, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64") };
}
