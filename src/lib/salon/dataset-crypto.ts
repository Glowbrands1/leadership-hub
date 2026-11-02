import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * Encrypted form of the Salon Details dataset, so it can ship in the repository
 * and the build without being readable. Each encryption makes a fresh AES-256-GCM
 * key for the (gzipped) data and wraps it with an RSA-OAEP public key.
 *
 * Only the public key is in the repository (tools/salon-import/salon-data-public-key.txt),
 * so anyone can re-encrypt updated data. The private key, which opens it, exists
 * only as SALON_DATA_PRIVATE_KEY in Vercel: whoever generated the key pair pasted
 * it there directly, and it never passes through the code, chat or logs.
 * tools/salon-import/encrypt-dataset.mjs writes the same format.
 */
export const FORMAT = "salon-dataset/rsa-oaep-256+aes-256-gcm+gzip/v2";
const AAD = "leadership-hub/salon-dataset/v2";

export interface EncryptedDataset {
  format: string;
  createdAt: string;
  keyId: string;
  wrappedKey: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

/** Accepts base64 DER (PKCS#8 / SPKI, as the key generator produces) or PEM. */
export function privateKeyFrom(text: string): KeyObject {
  const t = text.trim();
  return t.includes("BEGIN") ? createPrivateKey(t) : createPrivateKey({ key: Buffer.from(t, "base64"), format: "der", type: "pkcs8" });
}

export function publicKeyFrom(text: string): KeyObject {
  const t = text.trim();
  return t.includes("BEGIN") ? createPublicKey(t) : createPublicKey({ key: Buffer.from(t, "base64"), format: "der", type: "spki" });
}

/** Short fingerprint of a public key, stored with the data to catch a mismatched key pair. */
export function keyIdOf(publicKey: KeyObject): string {
  return createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("hex").slice(0, 16);
}

const OAEP = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" } as const;

export function decryptDataset(file: EncryptedDataset, privateKeyText: string): string {
  if (file.format !== FORMAT) throw new Error(`Unsupported dataset format: ${file.format}`);
  const key = privateKeyFrom(privateKeyText);
  if (keyIdOf(createPublicKey(key)) !== file.keyId) throw new Error("The dataset was encrypted for a different key pair.");
  const dataKey = privateDecrypt({ key, ...OAEP }, Buffer.from(file.wrappedKey, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", dataKey, Buffer.from(file.iv, "base64"));
  decipher.setAAD(Buffer.from(`${AAD}:${file.keyId}`));
  decipher.setAuthTag(Buffer.from(file.tag, "base64"));
  const zipped = Buffer.concat([decipher.update(Buffer.from(file.ciphertext, "base64")), decipher.final()]);
  return gunzipSync(zipped).toString("utf8");
}

export function encryptDataset(json: string, publicKeyText: string, createdAt = new Date().toISOString()): EncryptedDataset {
  const publicKey = publicKeyFrom(publicKeyText);
  const keyId = keyIdOf(publicKey);
  const dataKey = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dataKey, iv);
  cipher.setAAD(Buffer.from(`${AAD}:${keyId}`));
  const ciphertext = Buffer.concat([cipher.update(gzipSync(Buffer.from(json, "utf8"))), cipher.final()]);
  return {
    format: FORMAT,
    createdAt,
    keyId,
    wrappedKey: publicEncrypt({ key: publicKey, ...OAEP }, dataKey).toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}
