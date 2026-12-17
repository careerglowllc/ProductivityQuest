import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "crypto";

// Files are encrypted before they reach the database (AES-256-GCM, a fresh nonce per file), so a copy of the database
// alone does not give anyone the files. Each one is bound to its owner and its id: moved to another row or account, it
// no longer decrypts. The key comes from FILE_ENCRYPTION_KEY, or is derived from SESSION_SECRET when that is not set;
// every key that can be configured stays readable, so files encrypted before a key is added still open.

export interface FileKey { id: string; key: Buffer }

const derive = (secret: string, label: string): Buffer =>
  Buffer.from(hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.from("productivityquest-files", "utf8"), Buffer.from(label, "utf8"), 32));
const keyId = (key: Buffer) => createHash("sha256").update(key).digest("hex").slice(0, 12);

/** The keys this server can use, the one for new files first. Empty when neither secret is set. */
export function fileKeys(env: Record<string, string | undefined> = process.env): FileKey[] {
  const keys: Buffer[] = [];
  if (env.FILE_ENCRYPTION_KEY) keys.push(derive(env.FILE_ENCRYPTION_KEY, "file-encryption-key-v1"));
  if (env.SESSION_SECRET) keys.push(derive(env.SESSION_SECRET, "session-secret-v1"));
  return keys.map((key) => ({ id: keyId(key), key }));
}

const VERSION = 1;

export function encryptFile(plain: Buffer, boundTo: string, keys: readonly FileKey[]): { keyId: string; data: string } {
  const active = keys[0];
  if (!active) throw new Error("File encryption is not configured");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", active.key, nonce);
  cipher.setAAD(Buffer.from(boundTo, "utf8"));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { keyId: active.id, data: Buffer.concat([Buffer.from([VERSION]), nonce, cipher.getAuthTag(), body]).toString("base64") };
}

/** The file's bytes. Throws when the key is unknown or anything about the stored copy was changed. */
export function decryptFile(stored: string, storedKeyId: string, boundTo: string, keys: readonly FileKey[]): Buffer {
  const key = keys.find((k) => k.id === storedKeyId);
  if (!key) throw new Error("Unknown file key");
  const raw = Buffer.from(stored, "base64");
  if (raw[0] !== VERSION || raw.length < 29) throw new Error("Unreadable file");
  const decipher = createDecipheriv("aes-256-gcm", key.key, raw.subarray(1, 13));
  decipher.setAAD(Buffer.from(boundTo, "utf8"));
  decipher.setAuthTag(raw.subarray(13, 29));
  return Buffer.concat([decipher.update(raw.subarray(29)), decipher.final()]);
}
