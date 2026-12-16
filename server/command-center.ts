import type { Express, RequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { blockIdPattern, COMMAND_RECYCLE_CAP, commandDateSchema, commandEntryInput, commandImportSchema, commandLayoutInput, commandRestoreSchema, commandSectionRecycleInput, dayOverviewInput, type CommandEntry, type DayOverview, type RecycledItem } from "../shared/command-center";

export type RecycleInput = Omit<RecycledItem, "id" | "deletedAt"> & { data?: CommandEntry };

export interface CommandStore {
  email(userId: string): Promise<string | undefined>;
  list(userId: string): Promise<CommandEntry[]>;
  get(userId: string, id: string): Promise<CommandEntry | undefined>;
  insertOnce(userId: string, entry: CommandEntry): Promise<boolean>;
  update(userId: string, entry: CommandEntry): Promise<boolean>;
  remove(userId: string, id: string): Promise<boolean>;
  // Writes the entry as given, over a live copy or a deletion tombstone.
  restore(userId: string, entry: CommandEntry): Promise<void>;
  /** Adds to the account's Recycled bin and keeps only the newest `cap` items; returns the new item's id. */
  recycle(userId: string, item: RecycleInput, cap: number): Promise<number>;
  /** The account's bin, newest first, without the saved copies of deleted entries. */
  listRecycled(userId: string): Promise<RecycledItem[]>;
  getRecycled(userId: string, id: number): Promise<(RecycledItem & { data?: CommandEntry }) | undefined>;
  dropRecycled(userId: string, id: number): Promise<boolean>;
  /** Every date's Overview for the account, by date. */
  listOverviews(userId: string): Promise<Record<string, DayOverview>>;
  saveOverview(userId: string, date: string, overview: DayOverview): Promise<void>;
}

export function registerCommandCenter(app: Express, auth: RequestHandler, store: CommandStore, { recycleCap = COMMAND_RECYCLE_CAP } = {}) {
  app.use("/api/command-center", (_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    next();
  });
  app.get("/api/command-center", auth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      res.json((await store.list(userId)).sort((a, b) => b.date.localeCompare(a.date)));
    } catch {
      res.status(500).json({ message: "Could not load your strategy entries. Please retry." });
    }
  });
  app.post("/api/command-center/import", auth, async (req, res) => {
    const parsed = commandImportSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid strategy briefing file." });
    try {
      const userId = req.session.userId!;
      const email = await store.email(userId);
      if (email?.trim().toLowerCase() !== parsed.data.ownerEmail.trim().toLowerCase()) {
        return res.status(403).json({ message: "This briefing belongs to a different account. Sign into the account named in the file before importing." });
      }
      const entry: CommandEntry = { ...parsed.data.entry, updatedAt: new Date().toISOString() };
      if (!await store.insertOnce(userId, entry)) {
        return res.status(409).json({ message: "This briefing has already been imported or deleted. Existing entries were not changed." });
      }
      res.status(201).json(entry);
    } catch {
      res.status(500).json({ message: "Could not import your briefing. Please retry." });
    }
  });
  app.post("/api/command-center", auth, async (req, res) => {
    const parsed = commandEntryInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0].message });
    try {
      const entry: CommandEntry = { ...parsed.data, id: randomUUID(), updatedAt: new Date().toISOString() };
      await store.insertOnce(req.session.userId!, entry);
      res.status(201).json(entry);
    } catch {
      res.status(500).json({ message: "Could not save your entry. Your draft has not been saved." });
    }
  });
  app.patch("/api/command-center/:id/layout", auth, async (req, res) => {
    const parsed = commandLayoutInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid section order." });
    try {
      const userId = req.session.userId!;
      const existing = await store.get(userId, req.params.id);
      if (!existing) return res.status(404).json({ message: "Entry not found." });
      // Only the view changes: the text, the dates and updatedAt (which sorts the log) stay as they were.
      const entry = { ...existing, layout: parsed.data.layout, ...(parsed.data.collapsed ? { collapsed: parsed.data.collapsed } : {}) };
      if (!await store.update(userId, entry)) return res.status(404).json({ message: "Entry not found." });
      res.json(entry);
    } catch {
      res.status(500).json({ message: "Could not save the section order. Please retry." });
    }
  });
  app.patch("/api/command-center/:id", auth, async (req, res) => {
    const parsed = commandEntryInput.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0].message });
    try {
      const userId = req.session.userId!;
      const existing = await store.get(userId, req.params.id);
      if (!existing) return res.status(404).json({ message: "Entry not found." });
      const entry = { ...existing, ...parsed.data, updatedAt: new Date().toISOString() };
      if (!await store.update(userId, entry)) return res.status(404).json({ message: "Entry not found." });
      res.json(entry);
    } catch {
      res.status(500).json({ message: "Could not update your entry. Please retry." });
    }
  });
  app.put("/api/command-center/:id/restore", auth, async (req, res) => {
    const parsed = commandRestoreSchema.safeParse(req.body);
    if (!parsed.success || parsed.data.id !== req.params.id) return res.status(400).json({ message: "Invalid entry to restore." });
    try {
      await store.restore(req.session.userId!, parsed.data);
      res.json(parsed.data);
    } catch {
      res.status(500).json({ message: "Could not undo that. Please retry." });
    }
  });
  app.delete("/api/command-center/:id", auth, async (req, res) => {
    try {
      const userId = req.session.userId!;
      const existing = await store.get(userId, req.params.id);
      if (!existing) return res.status(404).json({ message: "Entry not found." });
      // Into the bin first, so a failure part way never loses the entry.
      const recycledId = await store.recycle(userId, {
        kind: "entry", entryId: existing.id, blockId: null, label: existing.title,
        entryTitle: existing.title, entryDate: existing.date, category: existing.category, data: existing,
      }, recycleCap);
      if (!await store.remove(userId, req.params.id)) {
        await store.dropRecycled(userId, recycledId);
        return res.status(404).json({ message: "Entry not found." });
      }
      res.json({ recycledId });
    } catch {
      res.status(500).json({ message: "Could not delete your entry. Please retry." });
    }
  });
  // Deletes one section of an entry, not the entry: it is hidden on the entry and waits in the bin.
  app.post("/api/command-center/:id/sections/:blockId/recycle", auth, async (req, res) => {
    const parsed = commandSectionRecycleInput.safeParse(req.body);
    if (!parsed.success || !blockIdPattern.test(req.params.blockId)) return res.status(400).json({ message: "Invalid section." });
    try {
      const userId = req.session.userId!;
      const existing = await store.get(userId, req.params.id);
      if (!existing) return res.status(404).json({ message: "Entry not found." });
      const blockId = req.params.blockId;
      const entry = { ...existing, recycledSections: Array.from(new Set([...(existing.recycledSections ?? []), blockId])) };
      const recycledId = await store.recycle(userId, {
        kind: "section", entryId: existing.id, blockId, label: parsed.data.label,
        entryTitle: existing.title, entryDate: existing.date, category: existing.category,
      }, recycleCap);
      if (!await store.update(userId, entry)) {
        await store.dropRecycled(userId, recycledId);
        return res.status(404).json({ message: "Entry not found." });
      }
      res.json({ recycledId, entry });
    } catch {
      res.status(500).json({ message: "Could not delete that section. Please retry." });
    }
  });
  // A date's Overview: its priority weights and optional one-line goals. Not part of any entry, so editing it never touches one.
  app.get("/api/command-center/overviews", auth, async (req, res) => {
    try {
      res.json(await store.listOverviews(req.session.userId!));
    } catch {
      res.status(500).json({ message: "Could not load your overviews. Please retry." });
    }
  });
  app.put("/api/command-center/overviews/:date", auth, async (req, res) => {
    const date = commandDateSchema.safeParse(req.params.date);
    const parsed = dayOverviewInput.safeParse(req.body);
    if (!date.success) return res.status(400).json({ message: "Choose a valid date." });
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0].message });
    try {
      const overview: DayOverview = { ...parsed.data, updatedAt: new Date().toISOString() };
      await store.saveOverview(req.session.userId!, date.data, overview);
      res.json(overview);
    } catch {
      res.status(500).json({ message: "Could not save the overview. Please retry." });
    }
  });
  app.get("/api/command-center/recycled", auth, async (req, res) => {
    try {
      res.json(await store.listRecycled(req.session.userId!));
    } catch {
      res.status(500).json({ message: "Could not load the Recycled bin. Please retry." });
    }
  });
  app.post("/api/command-center/recycled/:rid/restore", auth, async (req, res) => {
    const rid = Number(req.params.rid);
    if (!Number.isInteger(rid) || rid <= 0) return res.status(400).json({ message: "Invalid item." });
    try {
      const userId = req.session.userId!;
      const item = await store.getRecycled(userId, rid);
      if (!item) return res.status(404).json({ message: "That item is no longer in the Recycled bin." });
      let entry: CommandEntry;
      if (item.kind === "entry") {
        if (!item.data) return res.status(409).json({ message: "This entry has no saved copy to restore." });
        entry = item.data;
        await store.restore(userId, entry);
      } else {
        const existing = await store.get(userId, item.entryId);
        if (!existing) return res.status(409).json({ message: `Restore the entry “${item.entryTitle}” first; this section belongs to it.` });
        entry = { ...existing, recycledSections: (existing.recycledSections ?? []).filter(id => id !== item.blockId) };
        if (!await store.update(userId, entry)) return res.status(409).json({ message: `Restore the entry “${item.entryTitle}” first; this section belongs to it.` });
      }
      await store.dropRecycled(userId, rid);
      res.json({ entry });
    } catch {
      res.status(500).json({ message: "Could not restore that. Please retry." });
    }
  });
}
