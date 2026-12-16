import { and, desc, eq, like, ne, notInArray } from "drizzle-orm";
import { db } from "./db";
import { commandRecycled, userKv } from "../shared/schema";
import { storage } from "./storage";
import type { CommandStore } from "./command-center";
import type { CommandEntry, DayOverview, RecycledItem } from "../shared/command-center";

export const COMMAND_KEY_PREFIX = "command-entry:";
// A date's Overview lives under its own prefix, so it is never listed as an entry.
export const COMMAND_OVERVIEW_PREFIX = "command-overview:";
const deleted = '{"deleted":true}';
const scoped = (userId: string, id: string) => and(
  eq(userKv.userId, userId), eq(userKv.key, COMMAND_KEY_PREFIX + id), ne(userKv.value, deleted),
);
const summary = {
  id: commandRecycled.id, kind: commandRecycled.kind, entryId: commandRecycled.entryId, blockId: commandRecycled.blockId,
  label: commandRecycled.label, entryTitle: commandRecycled.entryTitle, entryDate: commandRecycled.entryDate,
  category: commandRecycled.category, deletedAt: commandRecycled.deletedAt,
};
const toItem = (row: { deletedAt: Date } & Record<string, unknown>) => ({ ...row, deletedAt: row.deletedAt.toISOString() }) as RecycledItem;
export const commandStore: CommandStore = {
  async email(userId) { return (await storage.getUser(userId))?.email ?? undefined; },
  async list(userId) {
    const rows = await db.select({ value: userKv.value }).from(userKv).where(and(
      eq(userKv.userId, userId), like(userKv.key, COMMAND_KEY_PREFIX + "%"), ne(userKv.value, deleted),
    ));
    return rows.map(row => JSON.parse(row.value) as CommandEntry);
  },
  async get(userId, id) {
    const [row] = await db.select({ value: userKv.value }).from(userKv).where(scoped(userId, id));
    return row ? JSON.parse(row.value) as CommandEntry : undefined;
  },
  async insertOnce(userId, entry) {
    const result = await db.insert(userKv).values({ userId, key: COMMAND_KEY_PREFIX + entry.id, value: JSON.stringify(entry) })
      .onConflictDoNothing({ target: [userKv.userId, userKv.key] }).returning({ id: userKv.id });
    return result.length > 0;
  },
  async update(userId, entry) {
    const result = await db.update(userKv).set({ value: JSON.stringify(entry), updatedAt: new Date() })
      .where(scoped(userId, entry.id)).returning({ id: userKv.id });
    return result.length > 0;
  },
  async restore(userId, entry) {
    const value = JSON.stringify(entry);
    await db.insert(userKv).values({ userId, key: COMMAND_KEY_PREFIX + entry.id, value })
      .onConflictDoUpdate({ target: [userKv.userId, userKv.key], set: { value, updatedAt: new Date() } });
  },
  async remove(userId, id) {
    // Keep a tombstone so the dated briefing is never re-seeded after deletion.
    const result = await db.update(userKv).set({ value: deleted, updatedAt: new Date() })
      .where(scoped(userId, id)).returning({ id: userKv.id });
    return result.length > 0;
  },
  async recycle(userId, { data, ...item }, cap) {
    const [row] = await db.insert(commandRecycled).values({ userId, ...item, data: data ? JSON.stringify(data) : null })
      .returning({ id: commandRecycled.id });
    const keep = db.select({ id: commandRecycled.id }).from(commandRecycled).where(eq(commandRecycled.userId, userId))
      .orderBy(desc(commandRecycled.deletedAt), desc(commandRecycled.id)).limit(cap);
    await db.delete(commandRecycled).where(and(eq(commandRecycled.userId, userId), notInArray(commandRecycled.id, keep)));
    return row.id;
  },
  async listRecycled(userId) {
    const rows = await db.select(summary).from(commandRecycled).where(eq(commandRecycled.userId, userId))
      .orderBy(desc(commandRecycled.deletedAt), desc(commandRecycled.id));
    return rows.map(toItem);
  },
  async getRecycled(userId, id) {
    const [row] = await db.select({ ...summary, data: commandRecycled.data }).from(commandRecycled)
      .where(and(eq(commandRecycled.userId, userId), eq(commandRecycled.id, id)));
    if (!row) return undefined;
    const { data, ...rest } = row;
    return { ...toItem(rest), data: data ? JSON.parse(data) as CommandEntry : undefined };
  },
  async dropRecycled(userId, id) {
    const result = await db.delete(commandRecycled).where(and(eq(commandRecycled.userId, userId), eq(commandRecycled.id, id)))
      .returning({ id: commandRecycled.id });
    return result.length > 0;
  },
  async listOverviews(userId) {
    const rows = await db.select({ key: userKv.key, value: userKv.value }).from(userKv)
      .where(and(eq(userKv.userId, userId), like(userKv.key, COMMAND_OVERVIEW_PREFIX + "%")));
    return Object.fromEntries(rows.map(row => [row.key.slice(COMMAND_OVERVIEW_PREFIX.length), JSON.parse(row.value) as DayOverview]));
  },
  async saveOverview(userId, date, overview) {
    const value = JSON.stringify(overview);
    await db.insert(userKv).values({ userId, key: COMMAND_OVERVIEW_PREFIX + date, value })
      .onConflictDoUpdate({ target: [userKv.userId, userKv.key], set: { value, updatedAt: new Date() } });
  },
};
