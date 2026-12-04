// Adds an $8/mo "Paige FD Twitter Premium" business expense (paid monthly to X) to financial_items for alexbaer321@gmail.com
// Usage: node -r dotenv/config add-paige-fd-twitter-premium.cjs

const { neon } = require('@neondatabase/serverless');

const ITEM = {
  item: 'Paige FD Twitter Premium',
  category: 'Business',
  tags: ['Business'],
  monthlyCost: 800, // cents
  recurType: 'Monthly',
  notes: 'X (Twitter) Premium for the Paige FD account, paid monthly to X',
};

async function run() {
  const sql = neon(process.env.DATABASE_URL);
  const user = await sql`SELECT id FROM users WHERE email = 'alexbaer321@gmail.com' LIMIT 1`;
  if (!user.length) { console.error('User not found'); return; }
  const userId = user[0].id;

  const exists = await sql`SELECT id FROM financial_items WHERE user_id = ${userId} AND item = ${ITEM.item} LIMIT 1`;
  if (exists.length) {
    console.log('Already exists, id:', exists[0].id);
    return;
  }

  const r = await sql`
    INSERT INTO financial_items (user_id, item, category, tags, monthly_cost, recur_type, notes)
    VALUES (${userId}, ${ITEM.item}, ${ITEM.category}, ${JSON.stringify(ITEM.tags)}, ${ITEM.monthlyCost}, ${ITEM.recurType}, ${ITEM.notes})
    RETURNING id
  `;
  console.log('✅ Inserted Paige FD Twitter Premium $8/mo, id:', r[0].id);
}

if (require.main === module) run().catch(console.error);

module.exports = { ITEM };
