import { neon } from '@neondatabase/serverless';

/**
 * Run essential migrations on server startup
 * This ensures critical columns exist even if migrations weren't run manually
 */
export async function runStartupMigrations() {
  const connectionString = process.env.DATABASE_URL;
  
  if (!connectionString) {
    console.error('❌ DATABASE_URL not set, skipping startup migrations');
    return;
  }

  const sql = neon(connectionString);
  
  try {
    console.log('🔄 Running startup migrations...');
    
    // Migration: Add campaign field if it doesn't exist
    await sql`
      ALTER TABLE tasks 
      ADD COLUMN IF NOT EXISTS campaign TEXT DEFAULT 'unassigned'
    `;
    
    // Update any NULL values to 'unassigned'
    await sql`
      UPDATE tasks 
      SET campaign = 'unassigned' 
      WHERE campaign IS NULL
    `;
    
    // Migration: Add timezone field to users table if it doesn't exist
    await sql`
      ALTER TABLE users 
      ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'America/New_York'
    `;

    // Migration: Per-account switch that moves overdue quests to today at midnight (off by default),
    // and the last day it ran so it runs once per local day.
    await sql`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS auto_roll_due_dates BOOLEAN DEFAULT false
    `;
    await sql`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS last_due_roll_day TEXT
    `;

    // Migration: Create questlines table if it doesn't exist
    await sql`
      CREATE TABLE IF NOT EXISTS questlines (
        id SERIAL PRIMARY KEY,
        user_id VARCHAR NOT NULL REFERENCES users(id),
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        icon TEXT DEFAULT '⚔️',
        completed BOOLEAN DEFAULT false,
        completed_at TIMESTAMPTZ,
        bonus_awarded BOOLEAN DEFAULT false,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;

    // Migration: Add questline fields to tasks table
    await sql`
      ALTER TABLE tasks
      ADD COLUMN IF NOT EXISTS questline_id INTEGER
    `;
    await sql`
      ALTER TABLE tasks
      ADD COLUMN IF NOT EXISTS questline_order INTEGER
    `;

    // Migration: Add structure_revision to questlines (guards concurrent task
    // structure changes when claiming completion rewards — see storage.ts
    // awardQuestlineCompletion)
    await sql`
      ALTER TABLE questlines
      ADD COLUMN IF NOT EXISTS structure_revision INTEGER NOT NULL DEFAULT 0
    `;

    // Migration: Add widget_preferences column to users table
    await sql`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS widget_preferences JSONB DEFAULT '{}'
    `;

    // Migration: Questlines can be grouped under another questline ("north star" nodes).
    await sql`
      ALTER TABLE questlines
      ADD COLUMN IF NOT EXISTS parent_questline_id INTEGER
    `;

    // Migration: Quest type chosen at creation (reminder | deadline | general). Existing quests
    // take the default, so every row has a value.
    await sql`
      ALTER TABLE tasks
      ADD COLUMN IF NOT EXISTS quest_type TEXT NOT NULL DEFAULT 'general'
    `;

    // Migration: Optional start date ("start working on this from here"). Nullable and not
    // backfilled, so existing quests keep their current behaviour.
    await sql`
      ALTER TABLE tasks
      ADD COLUMN IF NOT EXISTS start_date TIMESTAMPTZ
    `;

    // Migration: Reminder timing ("always" / "on-date"). Nullable and not backfilled, so every existing reminder stays
    // ongoing and behaves as before.
    await sql`
      ALTER TABLE tasks
      ADD COLUMN IF NOT EXISTS reminder_mode TEXT
    `;

    // Migration: Partial index backing the completed-task archive (newest-first pages,
    // "completed today" lookups, and the per-completion cap count).
    await sql`
      CREATE INDEX IF NOT EXISTS "IDX_tasks_user_completed_at"
      ON tasks (user_id, completed_at) WHERE completed = true
    `;

    // Migration: Add attachments column to tasks (inline base64 images/videos in the description)
    await sql`
      ALTER TABLE tasks
      ADD COLUMN IF NOT EXISTS attachments JSONB DEFAULT '[]'
    `;

    // Migration: Create per-user key-value store. Backs the finance/net-worth inputs ("nw-*"),
    // CPAP log ("cpap-*"), and NPC rolodex ("npcs-*") that previously lived only in browser
    // localStorage — now persisted server-side, synced across devices, and scoped per user.
    await sql`
      CREATE TABLE IF NOT EXISTS user_kv (
        id SERIAL PRIMARY KEY,
        user_id VARCHAR NOT NULL REFERENCES users(id),
        key TEXT NOT NULL,
        value TEXT NOT NULL DEFAULT '',
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS "IDX_user_kv_user" ON user_kv (user_id)
    `;
    await sql`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_user_kv_user_key" ON user_kv (user_id, key)
    `;

    // Migration: Command Center's Recycled bin (deleted entries and sections, restorable).
    await sql`
      CREATE TABLE IF NOT EXISTS command_recycled (
        id SERIAL PRIMARY KEY,
        user_id VARCHAR NOT NULL REFERENCES users(id),
        kind TEXT NOT NULL,
        entry_id TEXT NOT NULL,
        block_id TEXT,
        label TEXT NOT NULL,
        entry_title TEXT NOT NULL,
        entry_date TEXT NOT NULL,
        category TEXT NOT NULL,
        data TEXT,
        deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS "IDX_command_recycled_user" ON command_recycled (user_id, deleted_at)
    `;

    // Migration: private files attached to things (accomplishments), encrypted, one account each (see server/user-files.ts).
    await sql`
      CREATE TABLE IF NOT EXISTS user_files (
        id VARCHAR PRIMARY KEY,
        user_id VARCHAR NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        scope TEXT NOT NULL,
        item_key TEXT NOT NULL,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        key_id TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`
      CREATE INDEX IF NOT EXISTS "IDX_user_files_user" ON user_files (user_id, scope, item_key)
    `;

    // Migration: The "Housing" financial item category was always the Rocklin rental
    // property's costs, not personal housing — rename it so it's grouped with Investments
    // instead of Expenses, and free up "Personal Housing" as its own expense category.
    await sql`
      UPDATE financial_items
      SET category = 'Investment Property Housing'
      WHERE category = 'Housing'
    `;

    // Migration: a finance item can start or stop counting on a date, so a change to a bill is a new row
    // that begins that day and earlier months keep their old numbers.
    await sql`
      ALTER TABLE financial_items
      ADD COLUMN IF NOT EXISTS effective_from TEXT,
      ADD COLUMN IF NOT EXISTS effective_until TEXT
    `;
    
    console.log('✅ Startup migrations completed successfully');
  } catch (error) {
    console.error('❌ Startup migrations failed:', error);
    // Don't throw - let the app start anyway
  }
}
