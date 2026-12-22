// Renames "Ford Explorer Registration (estimate)" to "Ford Explorer Registration Texas": $78.25/yr, billed annually, for alexbaer321@gmail.com
// Usage: node -r dotenv/config rename-explorer-registration-texas.cjs

const { neon } = require('@neondatabase/serverless');

const OLD_NAME = 'Ford Explorer Registration (estimate)';
const ANNUAL_CENTS = 7825;
const ITEM = {
  item: 'Ford Explorer Registration Texas',
  category: 'Transportation',
  monthlyCost: Math.round(ANNUAL_CENTS / 12), // cents; the Finances page stores yearly items as their monthly amount
  recurType: 'Yearly (Amortized)',
  notes: '$78.25 billed annually',
};

async function run() {
  const sql = neon(process.env.DATABASE_URL);
  const user = await sql`SELECT id FROM users WHERE email = 'alexbaer321@gmail.com' LIMIT 1`;
  if (!user.length) { console.error('User not found'); return; }
  const userId = user[0].id;

  const rows = await sql`
    UPDATE financial_items
    SET item = ${ITEM.item}, monthly_cost = ${ITEM.monthlyCost}, recur_type = ${ITEM.recurType}, notes = ${ITEM.notes}, updated_at = NOW()
    WHERE user_id = ${userId} AND (item = ${OLD_NAME} OR item = ${ITEM.item})
    RETURNING id
  `;
  if (!rows.length) { console.log('No Explorer registration row found'); return; }
  console.log(`✅ ${ITEM.item} is now $78.25/yr (~$${(ITEM.monthlyCost / 100).toFixed(2)}/mo), billed annually, id(s):`, rows.map((r) => r.id).join(', '));
}

if (require.main === module) run().catch(console.error);

module.exports = { ITEM, OLD_NAME };
