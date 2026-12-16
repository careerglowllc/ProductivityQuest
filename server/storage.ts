import { tasks, shopItems, userProgress, userSkills, purchases, users, campaigns, financialItems, familyContributions, nwSnapshots, passwordResetTokens, mlSortingFeedback, mlSortingPreferences, calendarEvents, questlines, userKv, type Task, type InsertTask, type ShopItem, type InsertShopItem, type UserProgress, type InsertUserProgress, type UserSkill, type InsertUserSkill, type Purchase, type InsertPurchase, type User, type UpsertUser, type Campaign, type InsertCampaign, type FinancialItem, type InsertFinancialItem, type FamilyContribution, type InsertFamilyContribution, type NwSnapshot, type CalendarEvent, type InsertCalendarEvent, type Questline, type InsertQuestline } from "@shared/schema";
import { db } from "./db";
import { nextRecurringDate, nextRecurringStart } from "./recurrence";
import { eq, and, or, isNull, inArray, gt, gte, desc, sql, ilike, getTableColumns } from "drizzle-orm";

// Per-user ceiling on completed tasks kept in the archive. Rows stay in the tasks table, so this
// only guards runaway growth; with the completed-at index, 100k rows is cheap to page and count.
export const COMPLETED_ARCHIVE_CAP = 100_000;

// Archive list rows leave out attachments (inline base64 media can be megabytes per task).
export type CompletedTaskSummary = Omit<Task, "attachments">;
export type CompletedTaskQuery = { limit: number; offset: number; since?: Date; search?: string };

// Work labels that auto-file an unfiled task into a catch-all questline. Apple matches the
// Quests page's "Apple" filter, which treats the boolean flag and work filter as equivalent.
export const APPLE_SALARY_QUESTLINE = "Apple Salary";
export const MAILWISP_QUESTLINE = "MailWisp Quests";
const autoQuestlineTitle = (task: { apple?: boolean | null; businessWorkFilter?: string | null }): string | null => {
  if (task.apple === true || task.businessWorkFilter === "Apple") return APPLE_SALARY_QUESTLINE;
  if (task.businessWorkFilter === "MW") return MAILWISP_QUESTLINE;
  return null;
};

export interface IStorage {
  // User operations
  getUser(id: string): Promise<User | undefined>;
  getUserById(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(userData: { username: string; email: string; password: string }): Promise<User>;
  verifyPassword(password: string, hash: string): Promise<boolean>;
  updateUserPassword(userId: string, newPassword: string): Promise<boolean>;
  upsertUser(user: UpsertUser): Promise<User>;
  
  // Password reset operations
  createPasswordResetToken(userId: string, token: string, expiresAt: Date): Promise<void>;
  getPasswordResetToken(token: string): Promise<{ userId: string; expiresAt: Date; used: boolean } | undefined>;
  markPasswordResetTokenUsed(token: string): Promise<void>;
  
  updateUserSettings(userId: string, settings: { 
    notionApiKey?: string; 
    notionDatabaseId?: string; 
    googleAccessToken?: string; 
    googleRefreshToken?: string; 
    googleTokenExpiry?: Date;
    googleCalendarClientId?: string;
    googleCalendarClientSecret?: string;
    googleCalendarAccessToken?: string;
    googleCalendarRefreshToken?: string;
    googleCalendarTokenExpiry?: Date | null;
    googleCalendarSyncEnabled?: boolean;
    googleCalendarSyncDirection?: string;
    timezone?: string;
    autoRollDueDates?: boolean;
    lastDueRollDay?: string | null;
    widgetPreferences?: {
      overviewOrder?: string[];
      overviewVisible?: Record<string, boolean>;
      nwOrder?: string[];
      nwVisible?: Record<string, boolean>;
      dashOrder?: string[];
      dashSizes?: { vertical: number[]; top: number[]; bottom: number[] };
      dashboardNickname?: string;
      navOrder?: string[];
      ccOverview?: { order: string[]; collapsed: string[] };
    };
  }): Promise<User>;
  
  // Task operations
  getTasks(userId: string): Promise<Task[]>;
  getTasksForExport(userId: string): Promise<Omit<Task, "attachments">[]>;
  getTask(id: number, userId: string): Promise<Task | undefined>;
  createTask(task: InsertTask): Promise<Task>;
  updateTask(id: number, task: Partial<Task>, userId: string): Promise<Task | undefined>;
  deleteTask(id: number, userId: string): Promise<boolean>;
  completeTask(id: number, userId: string): Promise<Task | undefined>;
  uncompleteTask(id: number, userId: string): Promise<Task | undefined>;
  getRecycledTasks(userId: string): Promise<Task[]>;
  getCompletedTasks(userId: string, query: CompletedTaskQuery): Promise<{ tasks: CompletedTaskSummary[]; matched: number; total: number }>;
  countCompletedTasks(userId: string): Promise<number>;
  restoreTask(id: number, userId: string): Promise<Task | undefined>;
  permanentlyDeleteTask(id: number, userId: string): Promise<boolean>;
  permanentlyDeleteTasks(taskIds: number[], userId: string): Promise<number>;
  scheduleCompletedTaskDeletion(id: number, userId: string, deleteAt: Date): Promise<Task | undefined>;
  undoCompletedTaskDeletion(id: number, userId: string): Promise<Task | undefined>;
  getPendingCompletedTaskDeletions(userId: string): Promise<Task[]>;
  purgeExpiredCompletedTaskDeletions(): Promise<number>;
  
  // Shop operations
  getShopItems(): Promise<ShopItem[]>;
  getShopItemsForUser(userId: string): Promise<ShopItem[]>;
  getShopItem(id: number): Promise<ShopItem | undefined>;
  createShopItem(item: InsertShopItem): Promise<ShopItem>;
  updateShopItemPrice(id: number, cost: number, userId: string): Promise<ShopItem | undefined>;
  deleteShopItem(id: number, userId: string): Promise<boolean>;
  
  // User progress operations
  getUserProgress(userId: string): Promise<UserProgress>;
  updateUserProgress(userId: string, progress: Partial<UserProgress>): Promise<UserProgress>;
  addGold(userId: string, amount: number): Promise<UserProgress>;
  removeCompletionGold(userId: string, amount: number): Promise<UserProgress>;
  spendGold(userId: string, amount: number): Promise<UserProgress>;
  
  // Skill operations
  getUserSkills(userId: string): Promise<UserSkill[]>;
  getUserSkill(userId: string, skillName: string): Promise<UserSkill | undefined>;
  updateUserSkill(userId: string, skillName: string, updates: Partial<UserSkill>): Promise<UserSkill | undefined>;
  updateUserSkillById(userId: string, skillId: number, updates: Partial<UserSkill>): Promise<UserSkill | undefined>;
  addSkillXp(userId: string, skillName: string, xp: number): Promise<UserSkill | undefined>;
  ensureDefaultSkills(userId: string): Promise<void>;
  restoreDefaultSkills(userId: string): Promise<void>;
  
  // Purchase operations
  getPurchases(userId: string): Promise<Purchase[]>;
  createPurchase(purchase: InsertPurchase): Promise<Purchase>;
  usePurchase(id: number, userId: string): Promise<Purchase | undefined>;
  
  // Standalone calendar event operations
  getCalendarEvents(userId: string): Promise<CalendarEvent[]>;
  getCalendarEvent(id: number, userId: string): Promise<CalendarEvent | undefined>;
  createCalendarEvent(event: InsertCalendarEvent): Promise<CalendarEvent>;
  updateCalendarEvent(id: number, updates: Partial<CalendarEvent>, userId: string): Promise<CalendarEvent | undefined>;
  deleteCalendarEvent(id: number, userId: string): Promise<boolean>;
  
  // Questline operations
  getQuestlines(userId: string): Promise<Questline[]>;
  getQuestline(id: number, userId: string): Promise<Questline | undefined>;
  createQuestline(questline: InsertQuestline): Promise<Questline>;
  updateQuestline(userId: string, id: number, updates: Partial<Questline>): Promise<Questline | undefined>;
  awardQuestlineCompletion(
    userId: string,
    id: number,
    expectedStructureRevision: number,
    bonusGold: number,
    skillXpAwards: Record<string, number>,
  ): Promise<boolean>;
  reopenQuestlineForStructureChange(userId: string, id: number): Promise<void>;
  deleteQuestline(userId: string, id: number): Promise<boolean>;
  getQuestlineTasks(userId: string, questlineId: number): Promise<Task[]>;

  // Per-user key-value store (finance "nw-*", CPAP "cpap-*", NPC rolodex "npcs-*")
  getUserData(userId: string): Promise<Record<string, string>>;
  setUserData(userId: string, updates: Record<string, string>, deletes?: string[]): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  // Instance field (not a bare constant) so tests can exercise eviction at a tiny cap.
  archiveCap = COMPLETED_ARCHIVE_CAP;
  // Skill XP progression constants
  private readonly SKILL_BASE_XP = 100; // Base XP requirement for level 1->2
  private readonly SKILL_GROWTH_RATE = 0.02; // 2% growth rate per level (modular for future adjustment)

  constructor() {
    // Initialize default shop items
    this.initializeShopItems();
  }

  /**
   * Calculate XP required for a specific level using RPG-style exponential growth
   * Formula: XP_required = base * (1 + rate)^(level - 1)
   * @param level - The target level
   * @returns XP required to reach that level from the previous level
   */
  private calculateXpForLevel(level: number): number {
    if (level <= 1) return this.SKILL_BASE_XP;
    return Math.floor(this.SKILL_BASE_XP * Math.pow(1 + this.SKILL_GROWTH_RATE, level - 1));
  }

  private async initializeShopItems() {
    const defaultItems: InsertShopItem[] = [
      { name: "30 Minutes TV Time", description: "Watch your favorite show guilt-free", cost: 50, icon: "tv", category: "entertainment" },
      { name: "1 Hour Gaming", description: "Play your favorite video game", cost: 100, icon: "gamepad", category: "entertainment" },
      { name: "Reading Time", description: "45 minutes of leisurely reading", cost: 75, icon: "book", category: "relaxation" },
      { name: "Coffee Break", description: "Enjoy a premium coffee treat", cost: 30, icon: "coffee", category: "food" },
      { name: "Relaxation Session", description: "30 minutes of meditation or yoga", cost: 60, icon: "heart", category: "wellness" },
      { name: "Music Session", description: "Listen to your favorite playlist", cost: 40, icon: "music", category: "entertainment" },
      { name: "Nature Walk", description: "Take a peaceful walk in nature", cost: 45, icon: "🌲", category: "wellness" },
      { name: "Flower Garden", description: "Spend time tending your garden", cost: 55, icon: "🌸", category: "relaxation" },
      { name: "Stargazing Night", description: "Observe the stars and cosmos", cost: 70, icon: "⭐", category: "relaxation" },
      { name: "Mountain View", description: "Enjoy a scenic mountain escape", cost: 80, icon: "🏔️", category: "wellness" },
      { name: "Ocean Breeze", description: "Relax by the sea", cost: 65, icon: "🌊", category: "relaxation" },
      { name: "Sunset Moment", description: "Watch a beautiful sunset", cost: 50, icon: "🌅", category: "wellness" },
      { name: "Forest Bathing", description: "Immerse yourself in the forest", cost: 75, icon: "🌳", category: "wellness" },
      { name: "Butterfly Garden", description: "Visit a peaceful butterfly sanctuary", cost: 60, icon: "🦋", category: "relaxation" },
      { name: "Moonlight Serenity", description: "Find peace under the moon", cost: 55, icon: "🌙", category: "relaxation" },
      { name: "Rainbow Day", description: "Chase rainbows and find joy", cost: 90, icon: "🌈", category: "entertainment" },
      { name: "Herb Garden", description: "Grow your own healing herbs", cost: 65, icon: "🌿", category: "wellness" },
      { name: "Cherry Blossom", description: "Experience spring's beauty", cost: 85, icon: "🌺", category: "relaxation" },
      { name: "Desert Oasis", description: "Find tranquility in the desert", cost: 70, icon: "🌵", category: "relaxation" },
      { name: "Autumn Leaves", description: "Walk through fall foliage", cost: 50, icon: "🍂", category: "wellness" },
      { name: "Tropical Paradise", description: "Escape to a tropical island", cost: 95, icon: "🏝️", category: "entertainment" },
    ];

    // Defer initialization until first use to avoid blocking app startup
    setTimeout(async () => {
      try {
        // Multiple retry attempts with exponential backoff
        let retries = 3;
        while (retries > 0) {
          try {
            const existingItems = await db.select().from(shopItems);
            if (existingItems.length === 0) {
              await db.insert(shopItems).values(defaultItems);
              console.log("Shop items initialized successfully");
            }
            break;
          } catch (error) {
            retries--;
            if (retries === 0) {
              console.error("Failed to initialize shop items after multiple attempts:", error);
            } else {
              console.log(`Retrying shop initialization... ${retries} attempts left`);
              await new Promise(resolve => setTimeout(resolve, 2000 * (4 - retries))); // Exponential backoff
            }
          }
        }
      } catch (error) {
        console.error("Error during shop initialization:", error);
      }
    }, 5000); // 5 second delay
  }

  // User operations
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    const [user] = await db
      .insert(users)
      .values(userData)
      .onConflictDoUpdate({
        target: users.id,
        set: {
          ...userData,
          updatedAt: new Date(),
        },
      })
      .returning();
    return user;
  }

  async updateUserSettings(
    userId: string, 
    settings: { 
      notionApiKey?: string; 
      notionDatabaseId?: string; 
      googleAccessToken?: string; 
      googleRefreshToken?: string; 
      googleTokenExpiry?: Date;
      googleCalendarClientId?: string;
      googleCalendarClientSecret?: string;
      googleCalendarAccessToken?: string;
      googleCalendarRefreshToken?: string;
      googleCalendarTokenExpiry?: Date | null;
      googleCalendarSyncEnabled?: boolean;
      googleCalendarSyncDirection?: string;
      timezone?: string;
      autoRollDueDates?: boolean;
      lastDueRollDay?: string | null;
      widgetPreferences?: {
        overviewOrder?: string[];
        overviewVisible?: Record<string, boolean>;
        nwOrder?: string[];
        nwVisible?: Record<string, boolean>;
        dashOrder?: string[];
        dashSizes?: { vertical: number[]; top: number[]; bottom: number[] };
        dashboardNickname?: string;
        navOrder?: string[];
        ccOverview?: { order: string[]; collapsed: string[] };
      };
    }
  ): Promise<User> {
    const updateData: any = {
      updatedAt: new Date(),
    };
    
    // Only update fields that are provided
    if (settings.notionApiKey !== undefined) updateData.notionApiKey = settings.notionApiKey;
    if (settings.notionDatabaseId !== undefined) updateData.notionDatabaseId = settings.notionDatabaseId;
    if (settings.googleAccessToken !== undefined) updateData.googleAccessToken = settings.googleAccessToken;
    if (settings.googleRefreshToken !== undefined) updateData.googleRefreshToken = settings.googleRefreshToken;
    if (settings.googleTokenExpiry !== undefined) updateData.googleTokenExpiry = settings.googleTokenExpiry;
    if (settings.googleCalendarClientId !== undefined) updateData.googleCalendarClientId = settings.googleCalendarClientId;
    if (settings.googleCalendarClientSecret !== undefined) updateData.googleCalendarClientSecret = settings.googleCalendarClientSecret;
    if (settings.googleCalendarAccessToken !== undefined) updateData.googleCalendarAccessToken = settings.googleCalendarAccessToken;
    if (settings.googleCalendarRefreshToken !== undefined) updateData.googleCalendarRefreshToken = settings.googleCalendarRefreshToken;
    if (settings.googleCalendarTokenExpiry !== undefined) updateData.googleCalendarTokenExpiry = settings.googleCalendarTokenExpiry;
    if (settings.googleCalendarSyncEnabled !== undefined) updateData.googleCalendarSyncEnabled = settings.googleCalendarSyncEnabled;
    if (settings.googleCalendarSyncDirection !== undefined) updateData.googleCalendarSyncDirection = settings.googleCalendarSyncDirection;
    if (settings.timezone !== undefined) updateData.timezone = settings.timezone;
    if (settings.autoRollDueDates !== undefined) updateData.autoRollDueDates = settings.autoRollDueDates;
    if (settings.lastDueRollDay !== undefined) updateData.lastDueRollDay = settings.lastDueRollDay;
    if (settings.widgetPreferences !== undefined) updateData.widgetPreferences = settings.widgetPreferences;
    
    const [user] = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  // Task operations
  async getTasks(userId: string): Promise<Task[]> {
    try {
      console.log('🗄️  [storage.getTasks] Querying tasks for user:', userId);
      const result = await db.select().from(tasks)
        .where(and(
          eq(tasks.userId, userId),
          eq(tasks.recycled, false)
        ))
        .orderBy(tasks.createdAt);
      console.log('🗄️  [storage.getTasks] Found', result.length, 'tasks');
      return result;
    } catch (error: any) {
      console.error('❌ [storage.getTasks] Error:', error.message);
      console.error('❌ [storage.getTasks] Stack:', error.stack);
      throw error;
    }
  }

  // Every quest worth exporting: active ones plus the completed archive (which is stored as recycled
  // rows). Quests the user deleted stay out. Attachments are skipped; they are inline base64 media.
  async getTasksForExport(userId: string): Promise<Omit<Task, "attachments">[]> {
    const { attachments: _attachments, ...columns } = getTableColumns(tasks);
    return db.select(columns).from(tasks)
      .where(and(
        eq(tasks.userId, userId),
        or(
          eq(tasks.recycled, false),
          and(eq(tasks.completed, true), eq(tasks.recycledReason, "completed")),
        ),
      ))
      .orderBy(tasks.createdAt, tasks.id);
  }

  async getTask(id: number, userId: string): Promise<Task | undefined> {
    const [task] = await db.select().from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId)));
    return task;
  }

  async createTask(task: InsertTask): Promise<Task> {
    const values = { ...task };
    const autoTitle = values.questlineId == null ? autoQuestlineTitle(values) : null;
    if (autoTitle) {
      const questlineId = await this.getQuestlineIdByTitle(values.userId, autoTitle);
      if (questlineId != null) values.questlineId = questlineId;
    }
    const [newTask] = await db.insert(tasks).values(values).returning();
    return newTask;
  }

  async updateTask(id: number, task: Partial<Task>, userId: string): Promise<Task | undefined> {
    console.log(`🗄️ [storage.updateTask] Updating task ${id} with:`, JSON.stringify(task, null, 2));
    const updates = { ...task };
    // Only adopt a task that isn't already filed under a questline, so an explicit
    // placement by the user is never silently overridden.
    if (updates.questlineId === undefined && (updates.apple !== undefined || updates.businessWorkFilter !== undefined)) {
      const existing = await this.getTask(id, userId);
      const autoTitle = existing && existing.questlineId == null ? autoQuestlineTitle({ ...existing, ...updates }) : null;
      if (autoTitle) {
        const questlineId = await this.getQuestlineIdByTitle(userId, autoTitle);
        if (questlineId != null) updates.questlineId = questlineId;
      }
    }
    const [updatedTask] = await db
      .update(tasks)
      .set(updates)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
      .returning();
    console.log(`🗄️ [storage.updateTask] Result - scheduledTime: ${updatedTask?.scheduledTime}, googleEventId: ${updatedTask?.googleEventId}`);
    return updatedTask;
  }

  // Returns null when the user has no questline by that title, so the rule is a no-op for them.
  private async getQuestlineIdByTitle(userId: string, title: string): Promise<number | null> {
    const [row] = await db.select({ id: questlines.id }).from(questlines)
      .where(and(eq(questlines.userId, userId), eq(questlines.title, title)))
      .limit(1);
    return row?.id ?? null;
  }

  async deleteTask(id: number, userId: string): Promise<boolean> {
    // Move to recycling bin instead of hard delete
    const [recycledTask] = await db
      .update(tasks)
      .set({
        recycled: true,
        recycledAt: new Date(),
        recycledReason: 'deleted'
      })
      .where(and(
        eq(tasks.id, id),
        eq(tasks.userId, userId),
        eq(tasks.completed, false)
      ))
      .returning();
    return !!recycledTask;
  }

  async completeTask(id: number, userId: string): Promise<Task | undefined> {
    const task = await this.getTask(id, userId);
    if (!task || task.completed) return undefined;

    // Check if task is recurring (normalize: handle "⏳One-time", "one-time", null, etc.)
    const recurNormalized = (task.recurType || '').toLowerCase().replace(/[^a-z-]/g, '');
    const isRecurring = recurNormalized !== '' && recurNormalized !== 'one-time';
    
    if (isRecurring) {
      // For recurring tasks: award rewards but reschedule instead of completing
      const nextDueDate = this.calculateNextDueDate(task.dueDate, task.recurType);
      const nextStartDate = nextRecurringStart(task.startDate, task.recurType, nextDueDate);
      
      const [rescheduledTask] = await db
        .update(tasks)
        .set({
          dueDate: nextDueDate,
          ...(nextStartDate ? { startDate: nextStartDate } : {}),
          // Don't mark as completed, just reschedule — but stamp completedAt so
          // today's-completion stats/widgets can still credit this occurrence.
          completedAt: new Date(),
        })
        .where(and(
          eq(tasks.id, id),
          eq(tasks.userId, userId),
          eq(tasks.completed, false),
          task.dueDate ? eq(tasks.dueDate, task.dueDate) : isNull(tasks.dueDate)
        ))
        .returning();

      // Another request already completed/rescheduled this same occurrence.
      // Do not grant its rewards twice.
      if (!rescheduledTask) return undefined;

      // Award gold and update progress
      await this.addGold(userId, task.goldValue);

      // Award XP to skills if task has skill tags
      if (task.skillTags && task.skillTags.length > 0) {
        const { calculateXPPerSkill } = await import("./xpCalculation");
        const xpPerSkill = calculateXPPerSkill(task.importance, task.duration, task.skillTags.length);
        
        for (const skillName of task.skillTags) {
          await this.addSkillXp(userId, skillName, xpPerSkill);
        }
      }

      return rescheduledTask;
    } else {
      // For one-time tasks: complete and recycle as before
      await this.makeRoomInArchive(userId, 1);
      const [completedTask] = await db
        .update(tasks)
        .set({
          completed: true,
          completedAt: new Date(),
          recycled: true,
          recycledAt: new Date(),
          recycledReason: 'completed'
        })
        .where(and(
          eq(tasks.id, id),
          eq(tasks.userId, userId),
          eq(tasks.completed, false),
          eq(tasks.recycled, false),
          // Keep the archive bounded without deleting old relational task rows.
          // The condition is part of the write so concurrent completions cannot
          // both pass a stale application-side count.
          sql`(
            select count(*)
            from tasks as completed_archive
            where completed_archive.user_id = ${userId}
              and completed_archive.completed = true
          ) < ${this.archiveCap}`
        ))
        .returning();

      if (!completedTask) return undefined;

      // Award gold and update progress
      await this.addGold(userId, task.goldValue);

      // Award XP to skills if task has skill tags
      if (task.skillTags && task.skillTags.length > 0) {
        const { calculateXPPerSkill } = await import("./xpCalculation");
        const xpPerSkill = calculateXPPerSkill(task.importance, task.duration, task.skillTags.length);
        
        for (const skillName of task.skillTags) {
          await this.addSkillXp(userId, skillName, xpPerSkill);
        }
      }

      return completedTask;
    }
  }

  async uncompleteTask(id: number, userId: string): Promise<Task | undefined> {
    const [uncompletedTask] = await db
      .update(tasks)
      .set({
        completed: false,
        completedAt: null,
        recycled: false,
        recycledAt: null,
        recycledReason: null,
      })
      .where(and(
        eq(tasks.id, id),
        eq(tasks.userId, userId),
        eq(tasks.completed, true),
        eq(tasks.recycledReason, "completed"),
      ))
      .returning();
    return uncompletedTask;
  }

  /**
   * Calculate the next due date for a recurring task
   */
  private calculateNextDueDate(currentDueDate: Date | null, recurType: string | null): Date {
    return nextRecurringDate(currentDueDate, recurType);
  }

  async getRecycledTasks(userId: string): Promise<Task[]> {
    return await db.select().from(tasks)
      .where(and(
        eq(tasks.userId, userId),
        eq(tasks.recycled, true),
        eq(tasks.completed, false),
        eq(tasks.recycledReason, "deleted")
      ))
      .orderBy(desc(tasks.recycledAt));
  }

  // Paginated so the archive can hold far more rows than any one response ever carries.
  // `total` is the whole archive; `matched` is the rows that pass the search/since filters.
  async getCompletedTasks(userId: string, query: CompletedTaskQuery) {
    const { attachments: _attachments, ...summaryColumns } = getTableColumns(tasks);
    const archive = and(
      eq(tasks.userId, userId),
      eq(tasks.completed, true),
      eq(tasks.recycledReason, "completed"),
    );
    const filters = [archive];
    if (query.since) filters.push(gte(tasks.completedAt, query.since));
    if (query.search) {
      // Escape LIKE wildcards so a search for "50%" matches literally.
      const pattern = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
      filters.push(or(
        ilike(tasks.title, pattern),
        ilike(tasks.description, pattern),
        sql`${tasks.skillTags}::text ILIKE ${pattern}`,
        sql`${tasks.questlineId}::text ILIKE ${pattern}`,
      )!);
    }
    const where = and(...filters);

    const [rows, [matchedRow], [totalRow]] = await Promise.all([
      db.select(summaryColumns).from(tasks).where(where)
        .orderBy(desc(tasks.completedAt), desc(tasks.id))
        .limit(query.limit).offset(query.offset),
      db.select({ count: sql<number>`count(*)::int` }).from(tasks).where(where),
      db.select({ count: sql<number>`count(*)::int` }).from(tasks).where(archive),
    ]);
    return { tasks: rows, matched: matchedRow?.count ?? 0, total: totalRow?.count ?? 0 };
  }

  async countCompletedTasks(userId: string): Promise<number> {
    const [result] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(tasks)
      .where(and(eq(tasks.userId, userId), eq(tasks.completed, true)));
    return result?.count ?? 0;
  }

  // Frees room for `needed` new archive entries by deleting the oldest completed tasks. Tasks on a
  // questline map (questlineId set) are spared until no off-map completed task is left, so the maps
  // keep their history. Returns how many rows were deleted.
  async makeRoomInArchive(userId: string, needed = 1): Promise<number> {
    const overflow = (await this.countCompletedTasks(userId)) + needed - this.archiveCap;
    if (overflow <= 0) return 0;

    const victims = await db.select({ id: tasks.id, questlineId: tasks.questlineId }).from(tasks)
      .where(and(
        eq(tasks.userId, userId),
        eq(tasks.completed, true),
        eq(tasks.recycledReason, "completed"),
      ))
      // false sorts before true, so off-map tasks go first; legacy rows with no timestamp count as oldest.
      .orderBy(sql`(${tasks.questlineId} is not null)`, sql`${tasks.completedAt} asc nulls first`, tasks.id)
      .limit(overflow);
    if (!victims.length) return 0;

    const ids = victims.map((victim) => victim.id);
    // Children of a deleted parent become top-level rather than pointing at a missing row.
    await db.update(tasks).set({ parentTaskId: null })
      .where(and(eq(tasks.userId, userId), inArray(tasks.parentTaskId, ids)));
    await db.delete(tasks).where(and(eq(tasks.userId, userId), inArray(tasks.id, ids)));

    const fromMaps = victims.filter((victim) => victim.questlineId != null).length;
    console.log(`🗄️ [storage.makeRoomInArchive] Archive at cap (${this.archiveCap}); evicted ${ids.length} oldest completed task(s), ${fromMaps} from questline maps`);
    return ids.length;
  }

  async restoreTask(id: number, userId: string): Promise<Task | undefined> {
    const [restoredTask] = await db
      .update(tasks)
      .set({
        recycled: false,
        recycledAt: null,
        recycledReason: null
      })
      .where(and(
        eq(tasks.id, id),
        eq(tasks.userId, userId),
        eq(tasks.recycled, true),
        eq(tasks.completed, false),
        eq(tasks.recycledReason, "deleted")
      ))
      .returning();
    return restoredTask;
  }

  async permanentlyDeleteTask(id: number, userId: string): Promise<boolean> {
    const result = await db.delete(tasks)
      .where(and(
        eq(tasks.id, id),
        eq(tasks.userId, userId),
        eq(tasks.recycled, true),
        eq(tasks.completed, false),
        eq(tasks.recycledReason, "deleted")
      ));
    return (result.rowCount ?? 0) > 0;
  }

  async permanentlyDeleteTasks(taskIds: number[], userId: string): Promise<number> {
    if (taskIds.length === 0) return 0;
    
    const result = await db.delete(tasks)
      .where(and(
        inArray(tasks.id, taskIds),
        eq(tasks.userId, userId),
        eq(tasks.recycled, true),
        eq(tasks.completed, false),
        eq(tasks.recycledReason, "deleted")
      ));
    
    return result.rowCount ?? 0;
  }

  async scheduleCompletedTaskDeletion(id: number, userId: string, deleteAt: Date): Promise<Task | undefined> {
    const [task] = await db.update(tasks)
      .set({
        recycledReason: "pending-permanent-delete",
        recycledAt: deleteAt,
      })
      .where(and(
        eq(tasks.id, id),
        eq(tasks.userId, userId),
        eq(tasks.completed, true),
        eq(tasks.recycled, true),
        eq(tasks.recycledReason, "completed"),
      ))
      .returning();
    return task;
  }

  async undoCompletedTaskDeletion(id: number, userId: string): Promise<Task | undefined> {
    const [task] = await db.update(tasks)
      .set({
        recycledReason: "completed",
        recycledAt: new Date(),
      })
      .where(and(
        eq(tasks.id, id),
        eq(tasks.userId, userId),
        eq(tasks.completed, true),
        eq(tasks.recycled, true),
        eq(tasks.recycledReason, "pending-permanent-delete"),
        gt(tasks.recycledAt, new Date()),
      ))
      .returning();
    return task;
  }

  async getPendingCompletedTaskDeletions(userId: string): Promise<Task[]> {
    return db.select().from(tasks)
      .where(and(
        eq(tasks.userId, userId),
        eq(tasks.completed, true),
        eq(tasks.recycled, true),
        eq(tasks.recycledReason, "pending-permanent-delete"),
        gt(tasks.recycledAt, new Date()),
      ))
      .orderBy(tasks.recycledAt);
  }

  async purgeExpiredCompletedTaskDeletions(): Promise<number> {
    // Reparent direct children before deleting their completed parent. Keeping
    // this in one statement makes hierarchy repair and deletion atomic.
    const result = await db.execute(sql`
      WITH RECURSIVE expired AS MATERIALIZED (
        SELECT id, parent_task_id
        FROM tasks
        WHERE completed = true
          AND recycled = true
          AND recycled_reason = 'pending-permanent-delete'
          AND recycled_at <= now()
        FOR UPDATE
      ),
      resolved_children AS (
        SELECT
          child.id AS child_id,
          expired.parent_task_id AS candidate_parent_id,
          1 AS removed_depth,
          ARRAY[expired.id]::integer[] AS removed_path
        FROM tasks child
        JOIN expired ON child.parent_task_id = expired.id
        WHERE NOT EXISTS (SELECT 1 FROM expired self WHERE self.id = child.id)

        UNION ALL

        SELECT
          resolved.child_id,
          CASE
            WHEN ancestor.parent_task_id = ANY(resolved.removed_path || ancestor.id)
              THEN NULL
            ELSE ancestor.parent_task_id
          END,
          resolved.removed_depth + 1,
          resolved.removed_path || ancestor.id
        FROM resolved_children resolved
        JOIN expired ancestor ON ancestor.id = resolved.candidate_parent_id
      ),
      nearest_surviving_parent AS (
        SELECT child_id, candidate_parent_id, removed_depth
        FROM resolved_children resolved
        WHERE candidate_parent_id IS NULL
           OR NOT EXISTS (
             SELECT 1 FROM expired ancestor
             WHERE ancestor.id = resolved.candidate_parent_id
           )
      ),
      reparented AS (
        UPDATE tasks child
        SET parent_task_id = nearest.candidate_parent_id,
            indent_level = greatest(0, coalesce(child.indent_level, 0) - nearest.removed_depth)
        FROM nearest_surviving_parent nearest
        WHERE child.id = nearest.child_id
        RETURNING child.id
      )
      , deleted AS (
        DELETE FROM tasks doomed
        USING expired
        WHERE doomed.id = expired.id
        RETURNING doomed.id
      )
      SELECT count(*)::integer AS deleted_count
      FROM deleted
    `);
    return Number((result.rows[0] as { deleted_count?: number } | undefined)?.deleted_count ?? 0);
  }

  // Shop operations
  async getShopItems(): Promise<ShopItem[]> {
    return await db.select().from(shopItems);
  }

  async getShopItemsForUser(userId: string): Promise<ShopItem[]> {
    // Get global items (isGlobal = true) OR user-specific items (userId matches)
    const items = await db.select().from(shopItems)
      .where(
        or(
          eq(shopItems.isGlobal, true),
          eq(shopItems.userId, userId)
        )
      );
    
    return items;
  }

  async getShopItem(id: number): Promise<ShopItem | undefined> {
    const [item] = await db.select().from(shopItems).where(eq(shopItems.id, id));
    return item;
  }

  async createShopItem(item: InsertShopItem): Promise<ShopItem> {
    const [newItem] = await db.insert(shopItems).values(item).returning();
    return newItem;
  }

  async updateShopItemPrice(id: number, cost: number, userId: string): Promise<ShopItem | undefined> {
    // Only allow updating user-specific items
    const [updatedItem] = await db.update(shopItems)
      .set({ cost })
      .where(
        and(
          eq(shopItems.id, id),
          eq(shopItems.userId, userId)
        )
      )
      .returning();
    return updatedItem;
  }

  async deleteShopItem(id: number, userId: string): Promise<boolean> {
    // Only allow deleting user-specific items or if user created it
    const result = await db.delete(shopItems)
      .where(
        and(
          eq(shopItems.id, id),
          eq(shopItems.userId, userId)
        )
      );
    return true;
  }

  // User progress operations
  async getUserProgress(userId: string): Promise<UserProgress> {
    const [progress] = await db.select().from(userProgress)
      .where(eq(userProgress.userId, userId));
    
    if (!progress) {
      // Create initial progress for new user
      const [newProgress] = await db.insert(userProgress)
        .values({
          userId,
          goldTotal: 0,
          tasksCompleted: 0,
          goldSpent: 0,
        })
        .returning();
      return newProgress;
    }
    
    return progress;
  }

  async updateUserProgress(userId: string, progress: Partial<UserProgress>): Promise<UserProgress> {
    const [updatedProgress] = await db
      .update(userProgress)
      .set(progress)
      .where(eq(userProgress.userId, userId))
      .returning();
    return updatedProgress;
  }

  async addGold(userId: string, amount: number): Promise<UserProgress> {
    const [progress] = await db
      .update(userProgress)
      .set({
        goldTotal: sql`coalesce(${userProgress.goldTotal}, 0) + ${amount}`,
        tasksCompleted: sql`coalesce(${userProgress.tasksCompleted}, 0) + 1`,
      })
      .where(eq(userProgress.userId, userId))
      .returning();
    return progress;
  }

  async removeCompletionGold(userId: string, amount: number): Promise<UserProgress> {
    const [progress] = await db
      .update(userProgress)
      .set({
        goldTotal: sql`greatest(0, coalesce(${userProgress.goldTotal}, 0) - ${amount})`,
        tasksCompleted: sql`greatest(0, coalesce(${userProgress.tasksCompleted}, 0) - 1)`,
      })
      .where(eq(userProgress.userId, userId))
      .returning();
    return progress;
  }

  async spendGold(userId: string, amount: number): Promise<UserProgress> {
    const currentProgress = await this.getUserProgress(userId);
    const currentGold = currentProgress.goldTotal || 0;
    
    if (currentGold < amount) {
      throw new Error("Insufficient gold");
    }
    
    return await this.updateUserProgress(userId, {
      goldTotal: currentGold - amount,
      goldSpent: (currentProgress.goldSpent || 0) + amount,
    });
  }

  // Purchase operations
  async getPurchases(userId: string): Promise<Purchase[]> {
    return await db.select().from(purchases)
      .where(eq(purchases.userId, userId))
      .orderBy(purchases.purchasedAt);
  }

  async createPurchase(purchase: InsertPurchase): Promise<Purchase> {
    const [newPurchase] = await db.insert(purchases).values(purchase).returning();
    return newPurchase;
  }

  async usePurchase(id: number, userId: string): Promise<Purchase | undefined> {
    const [usedPurchase] = await db
      .update(purchases)
      .set({
        used: true,
        usedAt: new Date(),
      })
      .where(and(eq(purchases.id, id), eq(purchases.userId, userId)))
      .returning();
    return usedPurchase;
  }

  // Skill operations
  async getUserSkills(userId: string): Promise<UserSkill[]> {
    return await db.select().from(userSkills)
      .where(eq(userSkills.userId, userId));
  }

  async getUserSkill(userId: string, skillName: string): Promise<UserSkill | undefined> {
    const [skill] = await db.select().from(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.skillName, skillName)));
    return skill;
  }

  async updateUserSkill(userId: string, skillName: string, updates: Partial<UserSkill>): Promise<UserSkill | undefined> {
    const [updatedSkill] = await db
      .update(userSkills)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(and(eq(userSkills.userId, userId), eq(userSkills.skillName, skillName)))
      .returning();
    return updatedSkill;
  }

  async updateUserSkillById(userId: string, skillId: number, updates: Partial<UserSkill>): Promise<UserSkill | undefined> {
    const [updatedSkill] = await db
      .update(userSkills)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)))
      .returning();
    return updatedSkill;
  }

  async addSkillXp(userId: string, skillName: string, xpAmount: number): Promise<UserSkill | undefined> {
    // Get current skill
    const [currentSkill] = await db.select().from(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.skillName, skillName)));
    
    if (!currentSkill) {
      return undefined;
    }

    let newXp = currentSkill.xp + xpAmount;
    let newLevel = currentSkill.level;
    let newMaxXp = currentSkill.maxXp;

    // Level up logic (max level 99) using RPG-style exponential growth
    while (newXp >= newMaxXp && newLevel < 99) {
      newXp -= newMaxXp;
      newLevel++;
      // Calculate new XP requirement for next level using formula: base * (1 + rate)^(level - 1)
      newMaxXp = this.calculateXpForLevel(newLevel);
    }

    // If at max level, cap XP at maxXp
    if (newLevel >= 99) {
      newLevel = 99;
      newXp = Math.min(newXp, newMaxXp);
    }

    return await this.updateUserSkill(userId, skillName, {
      level: newLevel,
      xp: newXp,
      maxXp: newMaxXp,
    });
  }

  // Custom skill operations
  async createCustomSkill(userId: string, skillData: {
    skillName: string;
    skillIcon?: string;
    skillDescription?: string;
    skillMilestones?: string[];
    level?: number;
  }): Promise<UserSkill> {
    // Check if skill name already exists for this user
    const [existing] = await db.select().from(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.skillName, skillData.skillName)));
    
    if (existing) {
      throw new Error("A skill with this name already exists");
    }

    const level = skillData.level || 1;
    const [newSkill] = await db.insert(userSkills).values({
      userId,
      skillName: skillData.skillName,
      skillIcon: skillData.skillIcon || null,
      skillDescription: skillData.skillDescription || null,
      skillMilestones: (skillData.skillMilestones || null) as string[] | null,
      isCustom: true,
      level,
      xp: 0,
      maxXp: this.calculateXpForLevel(level),
    }).returning();

    return newSkill;
  }

  async deleteCustomSkill(userId: string, skillId: number): Promise<boolean> {
    // Only allow deleting custom skills
    const [skill] = await db.select().from(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)));
    
    if (!skill) {
      throw new Error("Skill not found");
    }

    if (!skill.isCustom) {
      throw new Error("Cannot delete default skills");
    }

    // Delete the skill
    await db.delete(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)));

    // Also remove this skill from any task skillTags
    const tasksWithSkill = await db.select().from(tasks)
      .where(eq(tasks.userId, userId));

    for (const task of tasksWithSkill) {
      if (task.skillTags && Array.isArray(task.skillTags)) {
        const updatedTags = task.skillTags.filter(tag => tag !== skill.skillName);
        if (updatedTags.length !== task.skillTags.length) {
          await db.update(tasks)
            .set({ skillTags: updatedTags })
            .where(eq(tasks.id, task.id));
        }
      }
    }

    return true;
  }

  async updateSkillIcon(userId: string, skillId: number, icon: string): Promise<void> {
    // Find the skill
    const [skill] = await db.select().from(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)));
    
    if (!skill) {
      throw new Error("Skill not found");
    }

    // Update the icon
    await db.update(userSkills)
      .set({ skillIcon: icon })
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)));
  }

  async updateSkill(
    userId: string, 
    skillId: number, 
    updates: { icon?: string; level?: number; xp?: number }
  ): Promise<void> {
    // Find the skill
    const [skill] = await db.select().from(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)));
    
    if (!skill) {
      throw new Error("Skill not found");
    }

    // Build update object
    const updateData: any = {};
    if (updates.icon) updateData.skillIcon = updates.icon;
    if (updates.level !== undefined) updateData.level = updates.level;
    if (updates.xp !== undefined) updateData.xp = updates.xp;
    updateData.updatedAt = new Date();

    // Update the skill
    await db.update(userSkills)
      .set(updateData)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)));
  }

  async updateSkillMilestones(
    userId: string,
    skillId: number,
    milestones: Array<{ id: string; title: string; level: number; x: number; y: number }>
  ): Promise<void> {
    // Find the skill
    const [skill] = await db.select().from(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)));
    
    if (!skill) {
      throw new Error("Skill not found");
    }

    // Update the constellation milestones
    await db.update(userSkills)
      .set({ 
        constellationMilestones: milestones,
        updatedAt: new Date()
      })
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)));
  }

  async toggleMilestoneCompletion(
    userId: string,
    skillId: number,
    milestoneId: string
  ): Promise<any> {
    // Find the skill
    const [skill] = await db.select().from(userSkills)
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)));
    
    if (!skill) {
      throw new Error("Skill not found");
    }

    // Get current completed milestones array
    const completedMilestones = (skill.completedMilestones as string[]) || [];
    
    // Toggle: if milestone is completed, remove it; if not, add it
    let updatedCompletedMilestones: string[];
    if (completedMilestones.includes(milestoneId)) {
      // Remove from completed
      updatedCompletedMilestones = completedMilestones.filter(id => id !== milestoneId);
    } else {
      // Add to completed
      updatedCompletedMilestones = [...completedMilestones, milestoneId];
    }

    // Update the skill
    const [updatedSkill] = await db.update(userSkills)
      .set({ 
        completedMilestones: updatedCompletedMilestones,
        updatedAt: new Date()
      })
      .where(and(eq(userSkills.userId, userId), eq(userSkills.id, skillId)))
      .returning();

    return updatedSkill;
  }

  private async initializeUserSkills(userId: string): Promise<void> {
    // Map skill names to their default icons
    const skillIconMap: Record<string, string> = {
      "Craftsman": "Wrench",
      "Artist": "Palette",
      "Mindset": "Brain",
      "Merchant": "Briefcase",
      "Physical": "Activity",
      "Scholar": "Book",
      "Connector": "Handshake",
      "Charisma": "Users",
      "Health": "Heart",
      "Explorer": "Compass"
    };

    const skillNames = [
      "Craftsman",
      "Artist", 
      "Mindset",
      "Merchant",
      "Physical",
      "Scholar",
      "Connector",
      "Charisma",
      "Health",
      "Explorer"
    ];

    const defaultSkills: InsertUserSkill[] = skillNames.map(name => ({
      userId,
      skillName: name,
      skillIcon: skillIconMap[name] || null,
      skillDescription: null,
      skillMilestones: null as string[] | null,
      isCustom: false,
      level: 1,
      xp: 0,
      maxXp: this.calculateXpForLevel(1), // Use formula for initial XP requirement
    }));

    await db.insert(userSkills).values(defaultSkills);
  }

  async ensureDefaultSkills(userId: string): Promise<void> {
    // Map skill names to their default icons
    const skillIconMap: Record<string, string> = {
      "Craftsman": "Wrench",
      "Artist": "Palette",
      "Mindset": "Brain",
      "Merchant": "Briefcase",
      "Physical": "Activity",
      "Scholar": "Book",
      "Connector": "Handshake",
      "Charisma": "Users",
      "Health": "Heart",
      "Explorer": "Compass"
    };

    const skillNames = [
      "Craftsman",
      "Artist", 
      "Mindset",
      "Merchant",
      "Physical",
      "Scholar",
      "Connector",
      "Charisma",
      "Health",
      "Explorer"
    ];

    console.log("ensureDefaultSkills called for user:", userId);

    // Get existing skills
    const existingSkills = await this.getUserSkills(userId);
    const existingSkillNames = existingSkills.map(s => s.skillName);
    console.log("Existing skills:", existingSkillNames);

    // Find missing default skills
    const missingSkills = skillNames.filter(name => !existingSkillNames.includes(name));
    console.log("Missing skills:", missingSkills);

    // Add missing skills
    if (missingSkills.length > 0) {
      const skillsToAdd: InsertUserSkill[] = missingSkills.map(name => ({
        userId,
        skillName: name,
        skillIcon: skillIconMap[name] || null,
        skillDescription: null,
        skillMilestones: null as string[] | null,
        isCustom: false,
        level: 1,
        xp: 0,
        maxXp: this.calculateXpForLevel(1), // Use formula for initial XP requirement
      }));

      console.log("Adding skills:", skillsToAdd);
      await db.insert(userSkills).values(skillsToAdd);
      console.log("Skills added successfully");
    } else {
      console.log("No missing skills to add");
    }
  }

  async restoreDefaultSkills(userId: string): Promise<void> {
    // Map skill names to their default icons
    const skillIconMap: Record<string, string> = {
      "Craftsman": "Wrench",
      "Artist": "Palette",
      "Mindset": "Brain",
      "Merchant": "Briefcase",
      "Physical": "Activity",
      "Scholar": "Book",
      "Connector": "Handshake",
      "Charisma": "Users",
      "Health": "Heart",
      "Explorer": "Compass"
    };

    const skillNames = [
      "Craftsman",
      "Artist", 
      "Mindset",
      "Merchant",
      "Physical",
      "Scholar",
      "Connector",
      "Charisma",
      "Health",
      "Explorer"
    ];

    console.log("restoreDefaultSkills called for user:", userId);

    if (!userId) {
      const msg = "restoreDefaultSkills called without userId";
      console.error(msg);
      throw new Error(msg);
    }

    try {
      // Delete ALL existing skills for this user
      await db.delete(userSkills).where(eq(userSkills.userId, userId));
      console.log("Deleted all existing skills for user:", userId);

      // Add all 9 default skills fresh
      const skillsToAdd: InsertUserSkill[] = skillNames.map(name => ({
        userId,
        skillName: name,
        skillIcon: skillIconMap[name] || null,
        skillDescription: null,
        skillMilestones: null as string[] | null,
        isCustom: false,
        level: 1,
        xp: 0,
        maxXp: this.calculateXpForLevel(1), // Use formula for initial XP requirement
      }));

      console.log("Adding fresh default skills count:", skillsToAdd.length, "for user:", userId);
      const result = await db.insert(userSkills).values(skillsToAdd);
      console.log("DB insert result for restoreDefaultSkills:", result);
      console.log("All 9 default skills restored successfully for user:", userId);
    } catch (error) {
      console.error("Error in restoreDefaultSkills for user:", userId, error);
      // Re-throw to let route handler return 500 with details
      throw error;
    }
  }

  // Authentication operations
  async getUserById(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(
      sql`LOWER(${users.username}) = LOWER(${username})`
    );
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async createUser(userData: { username: string; email: string; password: string }): Promise<User> {
    const bcrypt = await import('bcryptjs');
    // Cost factor 12 is the current industry-standard baseline for bcrypt (OWASP recommends >=10,
    // 12 is standard for new systems in 2025+). Existing password hashes at cost 10 still verify
    // fine via bcrypt.compare — this only affects newly hashed passwords going forward.
    const passwordHash = await bcrypt.hash(userData.password, 12);
    const id = `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    const [user] = await db.insert(users).values({
      id,
      username: userData.username,
      email: userData.email,
      passwordHash,
    }).returning();
    
    // Initialize user skills with all skills at level 1
    await this.initializeUserSkills(id);
    
    return user;
  }

  async verifyPassword(password: string, passwordHash: string): Promise<boolean> {
    const bcrypt = await import('bcryptjs');
    return bcrypt.compare(password, passwordHash);
  }

  async updateUserPassword(userId: string, newPassword: string): Promise<boolean> {
    const bcrypt = await import('bcryptjs');
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await db.update(users).set({ passwordHash }).where(eq(users.id, userId));
    return true;
  }

  // Password reset token operations
  async createPasswordResetToken(userId: string, token: string, expiresAt: Date): Promise<void> {
    await db.insert(passwordResetTokens).values({
      userId,
      token,
      expiresAt,
    });
  }

  async getPasswordResetToken(token: string): Promise<{ userId: string; expiresAt: Date; used: boolean } | undefined> {
    const [result] = await db.select().from(passwordResetTokens).where(eq(passwordResetTokens.token, token));
    if (!result) return undefined;
    return {
      userId: result.userId,
      expiresAt: result.expiresAt,
      used: result.used || false,
    };
  }

  async markPasswordResetTokenUsed(token: string): Promise<void> {
    await db.update(passwordResetTokens).set({ used: true }).where(eq(passwordResetTokens.token, token));
  }

  // Campaign operations
  async getCampaigns(userId: string): Promise<Campaign[]> {
    return db.select().from(campaigns).where(eq(campaigns.userId, userId));
  }

  async createCampaign(campaign: InsertCampaign): Promise<Campaign> {
    const [newCampaign] = await db.insert(campaigns).values(campaign).returning();
    return newCampaign;
  }

  async deleteCampaign(userId: string, campaignId: number): Promise<boolean> {
    const result = await db.delete(campaigns).where(
      and(eq(campaigns.id, campaignId), eq(campaigns.userId, userId))
    );
    return true;
  }

  async updateCampaign(userId: string, campaignId: number, updates: Partial<Campaign>): Promise<Campaign | undefined> {
    const [updated] = await db.update(campaigns)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.userId, userId)))
      .returning();
    return updated;
  }

  // Google Calendar operations
  async getTaskByGoogleEventId(userId: string, eventId: string): Promise<Task | undefined> {
    const result = await db.select().from(tasks).where(
      and(eq(tasks.userId, userId), eq(tasks.googleEventId, eventId))
    ).limit(1);
    return result[0];
  }

  async getUncompletedTasks(userId: string): Promise<Task[]> {
    return db.select().from(tasks).where(
      and(eq(tasks.userId, userId), eq(tasks.completed, false))
    );
  }

  async updateGoogleCalendarSettings(
    userId: string,
    settings: {
      googleCalendarClientId?: string;
      googleCalendarClientSecret?: string;
      googleCalendarRefreshToken?: string;
      googleCalendarAccessToken?: string;
      googleCalendarTokenExpiry?: Date;
      googleCalendarSyncEnabled?: boolean;
      googleCalendarSyncDirection?: string;
      googleCalendarLastSync?: Date;
    }
  ): Promise<User> {
    const [user] = await db
      .update(users)
      .set(settings)
      .where(eq(users.id, userId))
      .returning();
    return user;
  }

  // Financial items operations
  async getFinancialItems(userId: string): Promise<FinancialItem[]> {
    return db.select().from(financialItems).where(eq(financialItems.userId, userId));
  }

  async createFinancialItem(item: InsertFinancialItem): Promise<FinancialItem> {
    const [newItem] = await db.insert(financialItems).values(item).returning();
    return newItem;
  }

  async deleteFinancialItem(userId: string, itemId: number): Promise<boolean> {
    await db.delete(financialItems).where(
      and(eq(financialItems.id, itemId), eq(financialItems.userId, userId))
    );
    return true;
  }

  // Family contribution operations (parental financial help log)
  async getFamilyContributions(userId: string): Promise<FamilyContribution[]> {
    return db.select().from(familyContributions)
      .where(eq(familyContributions.userId, userId))
      .orderBy(familyContributions.dateGiven);
  }

  async createFamilyContribution(item: InsertFamilyContribution): Promise<FamilyContribution> {
    const [newItem] = await db.insert(familyContributions).values(item).returning();
    return newItem;
  }

  async deleteFamilyContribution(userId: string, itemId: number): Promise<boolean> {
    await db.delete(familyContributions).where(
      and(eq(familyContributions.id, itemId), eq(familyContributions.userId, userId))
    );
    return true;
  }

  // Net Worth snapshot operations
  async getNwSnapshots(userId: string): Promise<NwSnapshot[]> {
    return db.select().from(nwSnapshots)
      .where(eq(nwSnapshots.userId, userId))
      .orderBy(nwSnapshots.month);
  }

  async upsertNwSnapshot(userId: string, month: string, totalValue: number, breakdown: Record<string, number>): Promise<NwSnapshot> {
    const [row] = await db.insert(nwSnapshots)
      .values({ userId, month, totalValue, breakdown })
      .onConflictDoUpdate({
        target: [nwSnapshots.userId, nwSnapshots.month],
        set: { totalValue, breakdown, updatedAt: sql`now()` },
      })
      .returning();
    return row;
  }

  // ML Sorting operations
  async getMlSortingPreferences(userId: string): Promise<any | null> {
    const result = await db.select().from(mlSortingPreferences).where(eq(mlSortingPreferences.userId, userId)).limit(1);
    return result[0] || null;
  }

  async upsertMlSortingPreferences(userId: string, preferences: Partial<{
    preferredStartHour: number;
    preferredEndHour: number;
    priorityWeights: any;
    breakDuration: number;
    highPriorityTimePreference: string;
    totalApproved: number;
    totalCorrected: number;
  }>): Promise<void> {
    const existing = await this.getMlSortingPreferences(userId);
    if (existing) {
      await db.update(mlSortingPreferences)
        .set({ ...preferences, updatedAt: new Date() })
        .where(eq(mlSortingPreferences.userId, userId));
    } else {
      await db.insert(mlSortingPreferences).values({
        userId,
        ...preferences,
      });
    }
  }

  async saveMlSortingFeedback(feedback: {
    userId: string;
    date: Date;
    originalSchedule: any[];
    mlSortedSchedule: any[];
    userCorrectedSchedule?: any[];
    feedbackType: string;
    feedbackReason?: string;
    taskMetadata?: any[];
  }): Promise<void> {
    await db.insert(mlSortingFeedback).values(feedback);
  }

  async getMlSortingFeedback(userId: string, limit: number = 40): Promise<any[]> {
    const result = await db.select()
      .from(mlSortingFeedback)
      .where(eq(mlSortingFeedback.userId, userId))
      .orderBy(desc(mlSortingFeedback.createdAt))
      .limit(limit);
    return result;
  }

  // Standalone calendar event operations
  async getCalendarEvents(userId: string): Promise<CalendarEvent[]> {
    return await db.select().from(calendarEvents).where(eq(calendarEvents.userId, userId));
  }

  async getCalendarEvent(id: number, userId: string): Promise<CalendarEvent | undefined> {
    const [event] = await db.select().from(calendarEvents)
      .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, userId)));
    return event;
  }

  async createCalendarEvent(event: InsertCalendarEvent): Promise<CalendarEvent> {
    const [newEvent] = await db.insert(calendarEvents).values(event).returning();
    return newEvent;
  }

  async updateCalendarEvent(id: number, updates: Partial<CalendarEvent>, userId: string): Promise<CalendarEvent | undefined> {
    const [updated] = await db.update(calendarEvents)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, userId)))
      .returning();
    return updated;
  }

  async deleteCalendarEvent(id: number, userId: string): Promise<boolean> {
    const result = await db.delete(calendarEvents)
      .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, userId)));
    return (result.rowCount ?? 0) > 0;
  }

  // ── Questline operations ────────────────────────────────────────────

  async getQuestlines(userId: string): Promise<Questline[]> {
    return db.select().from(questlines).where(eq(questlines.userId, userId));
  }

  async getQuestline(id: number, userId: string): Promise<Questline | undefined> {
    const [ql] = await db.select().from(questlines)
      .where(and(eq(questlines.id, id), eq(questlines.userId, userId)));
    return ql;
  }

  async createQuestline(questline: InsertQuestline): Promise<Questline> {
    const [newQl] = await db.insert(questlines).values(questline).returning();
    return newQl;
  }

  async updateQuestline(userId: string, id: number, updates: Partial<Questline>): Promise<Questline | undefined> {
    const [updated] = await db.update(questlines)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(eq(questlines.id, id), eq(questlines.userId, userId)))
      .returning();
    return updated;
  }

  async awardQuestlineCompletion(
    userId: string,
    id: number,
    expectedStructureRevision: number,
    bonusGold: number,
    skillXpAwards: Record<string, number>,
  ): Promise<boolean> {
    // neon-http cannot run callback transactions. A single data-modifying CTE is
    // still one PostgreSQL statement, so the claim, rewards, level-ups, and
    // questline state either all commit or all roll back together.
    const result = await db.execute(sql`
      WITH RECURSIVE locked_tasks AS MATERIALIZED (
        SELECT completed, recycled, recycled_reason
        FROM tasks
        WHERE user_id = ${userId}
          AND questline_id = ${id}
        FOR UPDATE
      ),
      eligibility AS (
        SELECT count(*) > 0
          AND bool_and(completed OR (recycled AND recycled_reason = 'completed')) AS eligible
        FROM locked_tasks
      ),
      claimed AS (
        UPDATE questlines
        SET completed = true,
            completed_at = now(),
            bonus_awarded = true,
            updated_at = now()
        WHERE id = ${id}
          AND user_id = ${userId}
          AND structure_revision = ${expectedStructureRevision}
          AND coalesce(bonus_awarded, false) = false
          AND (SELECT eligible FROM eligibility)
        RETURNING id
      ),
      progress_award AS (
        UPDATE user_progress
        SET gold_total = coalesce(gold_total, 0) + ${bonusGold},
            tasks_completed = coalesce(tasks_completed, 0) + 1
        WHERE user_id = ${userId}
          AND EXISTS (SELECT 1 FROM claimed)
        RETURNING id
      ),
      skill_inputs AS (
        SELECT key AS skill_name, value::integer AS xp_award
        FROM jsonb_each_text(${JSON.stringify(skillXpAwards)}::jsonb)
      ),
      skill_start AS (
        SELECT us.id,
               us.level,
               us.xp + si.xp_award AS xp,
               us.max_xp
        FROM user_skills us
        JOIN skill_inputs si ON si.skill_name = us.skill_name
        CROSS JOIN claimed
        WHERE us.user_id = ${userId}
      ),
      skill_levels(id, level, xp, max_xp) AS (
        SELECT id, level, xp, max_xp
        FROM skill_start
        UNION ALL
        SELECT id,
               level + 1,
               xp - max_xp,
               floor(100 * power(1.02, level))::integer
        FROM skill_levels
        WHERE xp >= max_xp
          AND level < 99
      ),
      skill_final AS (
        SELECT DISTINCT ON (id)
               id,
               level,
               CASE WHEN level >= 99 THEN least(xp, max_xp) ELSE xp END AS xp,
               max_xp
        FROM skill_levels
        ORDER BY id, level DESC
      ),
      updated_skills AS (
        UPDATE user_skills us
        SET level = sf.level,
            xp = sf.xp,
            max_xp = sf.max_xp,
            updated_at = now()
        FROM skill_final sf
        WHERE us.id = sf.id
        RETURNING us.id
      )
      SELECT EXISTS (SELECT 1 FROM claimed) AS awarded
    `);
    return Boolean((result.rows[0] as { awarded?: boolean } | undefined)?.awarded);
  }

  async reopenQuestlineForStructureChange(userId: string, id: number): Promise<void> {
    await db.update(questlines)
      .set({
        completed: false,
        completedAt: null,
        structureRevision: sql`${questlines.structureRevision} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(questlines.id, id), eq(questlines.userId, userId)));
  }

  async deleteQuestline(userId: string, id: number): Promise<boolean> {
    // Also clear questlineId from all tasks in this questline
    await db.update(tasks)
      .set({ questlineId: null, questlineOrder: null })
      .where(and(eq(tasks.userId, userId), eq(tasks.questlineId, id)));
    const result = await db.delete(questlines)
      .where(and(eq(questlines.id, id), eq(questlines.userId, userId)));
    return (result.rowCount ?? 0) > 0;
  }

  async getQuestlineTasks(userId: string, questlineId: number): Promise<Task[]> {
    return db.select().from(tasks)
      .where(and(
        eq(tasks.userId, userId),
        eq(tasks.questlineId, questlineId),
        or(isNull(tasks.recycledReason), sql`${tasks.recycledReason} <> 'pending-permanent-delete'`),
      ))
      .orderBy(tasks.questlineOrder);
  }

  // ── Per-user key-value store ────────────────────────────────────────
  // Backs client features that previously persisted only to browser localStorage
  // (finance / net-worth "nw-*", CPAP log "cpap-*", NPC rolodex "npcs-*"). Every query is
  // scoped to the authenticated userId, so one user can never read or write another's data.

  async getUserData(userId: string): Promise<Record<string, string>> {
    const rows = await db.select().from(userKv).where(eq(userKv.userId, userId));
    const out: Record<string, string> = {};
    for (const row of rows) out[row.key] = row.value ?? "";
    return out;
  }

  async setUserData(userId: string, updates: Record<string, string>, deletes: string[] = []): Promise<void> {
    // Upsert each provided key (insert, or update the value on conflict of the
    // (user_id, key) unique index).
    for (const [key, value] of Object.entries(updates ?? {})) {
      await db.insert(userKv)
        .values({ userId, key, value: value ?? "", updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [userKv.userId, userKv.key],
          set: { value: value ?? "", updatedAt: new Date() },
        });
    }
    // Remove any keys the client explicitly cleared.
    if (deletes && deletes.length > 0) {
      await db.delete(userKv)
        .where(and(eq(userKv.userId, userId), inArray(userKv.key, deletes)));
    }
  }
}

export const storage = new DatabaseStorage();