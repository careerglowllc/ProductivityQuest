// Renames "Gas placeholder while in bay" to "Gas Expense Estimate" and sets it to $50/mo, billed monthly, for alexbaer321@gmail.com
// Usage: node -r dotenv/config rename-gas-expense-estimate.cjs

const { neon } = require('@neondatabase/serverless');

const OLD_NAME = 'Gas placeholder while in bay';
const ITEM = {
  item: 'Gas Expense Estimate',
  category: 'Transportation',
  monthlyCost: 5000, // cents
  recurType: 'Monthly',
};

async function run() {
  const sql = neon(process.env.DATABASE_URL);
  const user = await sql`SELECT id FROM users WHERE email = 'alexbaer321@gmail.com' LIMIT 1`;
  if (!user.length) { console.error('User not found'); return; }
  const userId = user[0].id;

  const rows = await sql`
    UPDATE financial_items
    SET item = ${ITEM.item}, monthly_cost = ${ITEM.monthlyCost}, recur_type = ${ITEM.recurType}, updated_at = NOW()
    WHERE user_id = ${userId} AND (item = ${OLD_NAME} OR item = ${ITEM.item})
    RETURNING id
  `;
  if (!rows.length) { console.log('No gas expense row found'); return; }
  console.log(`✅ Gas Expense Estimate is now $${ITEM.monthlyCost / 100}/mo, billed monthly, id(s):`, rows.map((r) => r.id).join(', '));
}

if (require.main === module) run().catch(console.error);

module.exports = { ITEM, OLD_NAME };
