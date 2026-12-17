import express, { type Express, type Request, type RequestHandler, type Response } from "express";
import rateLimit from "express-rate-limit";
import { randomUUID } from "crypto";
import { checkUpload, MAX_PDF_BYTES } from "./file-safety";
import { decryptFile, encryptFile, fileKeys, type FileKey } from "./file-crypto";
import {
  ITEM_KEY_PATTERN, MAX_BYTES_PER_USER, MAX_FILES_PER_ITEM, MAX_FILES_PER_USER, UPLOAD_HEADER, UPLOAD_TERMS_VERSION, isFileScope,
  type FileScope, type UserFile, type UserFileMime,
} from "@shared/user-files";

export interface StoredUserFile extends UserFile { keyId: string; data: string }

// Every read and write is for one account: a file id from another account is simply not found.
export interface FileStore {
  list(userId: string, scope: FileScope): Promise<UserFile[]>;
  get(userId: string, id: string): Promise<StoredUserFile | undefined>;
  insert(userId: string, file: StoredUserFile): Promise<void>;
  remove(userId: string, id: string): Promise<boolean>;
  usage(userId: string): Promise<{ files: number; bytes: number }>;
  countInItem(userId: string, scope: FileScope, itemKey: string): Promise<number>;
  termsAccepted(userId: string): Promise<{ version: string; acceptedAt: string } | undefined>;
  acceptTerms(userId: string, version: string, acceptedAt: string): Promise<void>;
}

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const userOf = (req: Request) => (req.session as unknown as { userId: string }).userId;
const noStore = (res: Response) => res.set("Cache-Control", "private, no-store");
const publicPart = ({ keyId: _k, data: _d, ...file }: StoredUserFile): UserFile => file;

export function registerUserFiles(app: Express, auth: RequestHandler, store: FileStore, options: { keys?: FileKey[]; uploadsPer10Min?: number; now?: () => Date } = {}) {
  const keys = options.keys ?? fileKeys();
  const now = options.now ?? (() => new Date());

  // A custom header that a form, link or image on another site cannot send, on top of the SameSite cookie.
  const fromApp: RequestHandler = (req, res, next) => {
    if (req.get(UPLOAD_HEADER) === "1") next();
    else res.status(403).json({ message: "This request must come from the app." });
  };
  const limiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: options.uploadsPer10Min ?? 60,
    keyGenerator: (req) => `files:${userOf(req)}`,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    message: { message: "Too many uploads. Please wait a few minutes and try again." },
  });
  // The file arrives as raw bytes, up to just over the largest size allowed.
  const raw = express.raw({ type: () => true, limit: MAX_PDF_BYTES + 1024 });
  const readBody: RequestHandler = (req, res, next) => raw(req, res, (error?: { type?: string }) => {
    if (!error) return next();
    res.status(error.type === "entity.too.large" ? 413 : 400).json({ message: error.type === "entity.too.large" ? "That file is too large." : "Could not read that file." });
  });

  app.get("/api/files/terms", auth, async (req, res) => {
    const accepted = await store.termsAccepted(userOf(req));
    noStore(res).json({ version: UPLOAD_TERMS_VERSION, accepted: accepted?.version === UPLOAD_TERMS_VERSION, acceptedAt: accepted?.acceptedAt ?? null });
  });

  app.post("/api/files/terms", auth, fromApp, async (req, res) => {
    if (req.body?.version !== UPLOAD_TERMS_VERSION) return res.status(400).json({ message: "Those terms are out of date. Reload and read them again." });
    await store.acceptTerms(userOf(req), UPLOAD_TERMS_VERSION, now().toISOString());
    res.status(204).end();
  });

  app.get("/api/files", auth, async (req, res) => {
    if (!isFileScope(req.query.scope)) return res.status(400).json({ message: "Unknown file scope." });
    noStore(res).json(await store.list(userOf(req), req.query.scope));
  });

  app.post("/api/files", auth, fromApp, limiter, readBody, async (req, res) => {
    const user = userOf(req);
    const { scope, item, name } = req.query;
    if (!isFileScope(scope) || typeof item !== "string" || !ITEM_KEY_PATTERN.test(item) || (name !== undefined && (typeof name !== "string" || name.length > 300))) {
      return res.status(400).json({ message: "That upload is missing what it belongs to." });
    }
    const terms = await store.termsAccepted(user);
    if (terms?.version !== UPLOAD_TERMS_VERSION) return res.status(428).json({ message: "Please read and accept the upload notice first.", code: "TERMS_REQUIRED" });
    if (keys.length === 0) return res.status(503).json({ message: "File storage is not set up on this server." });

    const checked = checkUpload(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), name);
    if (!checked.ok) return res.status(checked.status).json({ message: checked.message });
    if (await store.countInItem(user, scope, item) >= MAX_FILES_PER_ITEM) {
      return res.status(409).json({ message: `Each item can hold up to ${MAX_FILES_PER_ITEM} files.` });
    }
    const usage = await store.usage(user);
    if (usage.files >= MAX_FILES_PER_USER || usage.bytes + checked.data.length > MAX_BYTES_PER_USER) {
      return res.status(413).json({ message: "Your file storage is full. Delete some files and try again." });
    }

    const id = randomUUID();
    const sealed = encryptFile(checked.data, `${user}:${id}`, keys);
    const file: StoredUserFile = {
      id, scope, itemKey: item, name: checked.name, mime: checked.mime as UserFileMime, size: checked.data.length,
      createdAt: now().toISOString(), keyId: sealed.keyId, data: sealed.data,
    };
    await store.insert(user, file);
    noStore(res).status(201).json(publicPart(file));
  });

  // Served only to its owner, as a download that cannot run anything or be shown inside another site. The app fetches
  // it and shows it itself.
  app.get("/api/files/:id", auth, async (req, res) => {
    const user = userOf(req);
    const id = req.params.id;
    const file = FILE_ID.test(id) ? await store.get(user, id) : undefined;
    if (!file) return res.status(404).json({ message: "File not found." });
    let bytes: Buffer;
    try {
      bytes = decryptFile(file.data, file.keyId, `${user}:${id}`, keys);
    } catch {
      return res.status(500).json({ message: "This file can't be opened." });
    }
    const ascii = file.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    res.set({
      "Content-Type": file.mime,
      "Content-Length": String(bytes.length),
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
    });
    res.end(bytes);
  });

  app.delete("/api/files/:id", auth, fromApp, async (req, res) => {
    const id = req.params.id;
    if (!FILE_ID.test(id) || !(await store.remove(userOf(req), id))) return res.status(404).json({ message: "File not found." });
    res.status(204).end();
  });
}
