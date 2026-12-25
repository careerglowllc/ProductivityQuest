// Removes the "Replit Core (CareerGlow)" expense from financial_items for alexbaer321@gmail.com
// Usage: node -r dotenv/config remove-replit-core.cjs

const { neon } = require('@neondatabase/serverless');

const ITEM_NAME = 'Replit Core (CareerGlow)';

async function run() {
  const sql = neon(process.env.DATABASE_URL);
  const user = await sql`SELECT id FROM users WHERE email = 'alexbaer321@gmail.com' LIMIT 1`;
  if (!user.length) { console.error('User not found'); return; }
  const rows = await sql`DELETE FROM financial_items WHERE user_id = ${user[0].id} AND item = ${ITEM_NAME} RETURNING id`;
  console.log(rows.length ? `✅ Removed ${ITEM_NAME}, id(s): ${rows.map((r) => r.id).join(', ')}` : 'Nothing to remove (already gone)');
}

if (require.main === module) run().catch(console.error);

module.exports = { ITEM_NAME };
