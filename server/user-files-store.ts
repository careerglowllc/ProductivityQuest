import { and, asc, count, eq, sum } from "drizzle-orm";
import { db } from "./db";
import { userFiles, userKv } from "../shared/schema";
import type { FileStore, StoredUserFile } from "./user-files";
import type { UserFile } from "../shared/user-files";

// Kept out of the client's synced data: /api/user-data leaves this key out, and only the files API writes it.
export const FILES_TERMS_KEY = "files-terms";

const listed = {
  id: userFiles.id, scope: userFiles.scope, itemKey: userFiles.itemKey, name: userFiles.name, mime: userFiles.mime,
  size: userFiles.size, createdAt: userFiles.createdAt,
};
const toFile = <T extends { createdAt: Date }>(row: T) => ({ ...row, createdAt: row.createdAt.toISOString() });

export const fileStore: FileStore = {
  async list(userId, scope) {
    const rows = await db.select(listed).from(userFiles).where(and(eq(userFiles.userId, userId), eq(userFiles.scope, scope))).orderBy(asc(userFiles.createdAt));
    return rows.map((row) => toFile(row) as UserFile);
  },
  async get(userId, id) {
    const [row] = await db.select().from(userFiles).where(and(eq(userFiles.userId, userId), eq(userFiles.id, id)));
    if (!row) return undefined;
    const { userId: _owner, ...file } = row;
    return toFile(file) as StoredUserFile;
  },
  async insert(userId, file) {
    await db.insert(userFiles).values({ ...file, userId, createdAt: new Date(file.createdAt) });
  },
  async remove(userId, id) {
    const rows = await db.delete(userFiles).where(and(eq(userFiles.userId, userId), eq(userFiles.id, id))).returning({ id: userFiles.id });
    return rows.length > 0;
  },
  async usage(userId) {
    const [row] = await db.select({ files: count(), bytes: sum(userFiles.size) }).from(userFiles).where(eq(userFiles.userId, userId));
    return { files: Number(row?.files ?? 0), bytes: Number(row?.bytes ?? 0) };
  },
  async countInItem(userId, scope, itemKey) {
    const [row] = await db.select({ files: count() }).from(userFiles)
      .where(and(eq(userFiles.userId, userId), eq(userFiles.scope, scope), eq(userFiles.itemKey, itemKey)));
    return Number(row?.files ?? 0);
  },
  async termsAccepted(userId) {
    const [row] = await db.select({ value: userKv.value }).from(userKv).where(and(eq(userKv.userId, userId), eq(userKv.key, FILES_TERMS_KEY)));
    if (!row) return undefined;
    try {
      const value = JSON.parse(row.value) as { version?: unknown; acceptedAt?: unknown };
      return typeof value.version === "string" && typeof value.acceptedAt === "string" ? { version: value.version, acceptedAt: value.acceptedAt } : undefined;
    } catch { return undefined; }
  },
  async acceptTerms(userId, version, acceptedAt) {
    const value = JSON.stringify({ version, acceptedAt });
    await db.insert(userKv).values({ userId, key: FILES_TERMS_KEY, value })
      .onConflictDoUpdate({ target: [userKv.userId, userKv.key], set: { value, updatedAt: new Date() } });
  },
};
