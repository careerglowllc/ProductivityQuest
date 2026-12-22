// Sets the 2021 Explorer Car Insurance (Progressive) to $200.78/mo, billed every 6 months, for alexbaer321@gmail.com
// Usage: node -r dotenv/config update-explorer-insurance.cjs

const { neon } = require('@neondatabase/serverless');

const ITEM = {
  item: '2021 Explorer Car Insurance (Progressive)',
  monthlyCost: 20078, // cents per month
  recurType: '2x a Year', // billed every 6 months
};

async function run() {
  const sql = neon(process.env.DATABASE_URL);
  const user = await sql`SELECT id FROM users WHERE email = 'alexbaer321@gmail.com' LIMIT 1`;
  if (!user.length) { console.error('User not found'); return; }
  const userId = user[0].id;

  const rows = await sql`
    UPDATE financial_items
    SET monthly_cost = ${ITEM.monthlyCost}, recur_type = ${ITEM.recurType}, updated_at = NOW()
    WHERE user_id = ${userId} AND item = ${ITEM.item}
    RETURNING id
  `;
  if (!rows.length) { console.log('No Explorer insurance row found'); return; }
  console.log(`✅ ${ITEM.item} is now $${ITEM.monthlyCost / 100}/mo, billed every 6 months, id(s):`, rows.map((r) => r.id).join(', '));
}

if (require.main === module) run().catch(console.error);

module.exports = { ITEM };
