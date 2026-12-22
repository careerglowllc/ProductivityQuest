// Adds an estimated $12/yr Travis County annual vehicle emissions test (billed annually) to financial_items for alexbaer321@gmail.com
// Usage: node -r dotenv/config add-travis-county-emissions-test.cjs

const { neon } = require('@neondatabase/serverless');

const ANNUAL_CENTS = 1200;
const ITEM = {
  item: 'Travis County Vehicle Emissions Test (estimate)',
  category: 'Transportation',
  tags: [],
  monthlyCost: ANNUAL_CENTS / 12, // cents; the Finances page stores yearly items as their monthly amount
  recurType: 'Yearly (Amortized)',
  notes: 'Estimated $12 billed annually for the annual vehicle emissions test in Travis County',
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
  console.log('✅ Inserted Travis County emissions test $12/yr ($1/mo amortized), id:', r[0].id);
}

if (require.main === module) run().catch(console.error);

module.exports = { ITEM };
