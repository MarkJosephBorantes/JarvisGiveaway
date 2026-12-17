const { Pool } = require('pg');

const TZ = /^[A-Za-z_/+-]+$/.test(process.env.APP_TZ || '') ? process.env.APP_TZ : 'Asia/Manila';

const pool = new Pool(
  process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        host: process.env.PGHOST || 'localhost',
        port: Number(process.env.PGPORT || 5432),
        user: process.env.PGUSER || 'postgres',
        password: process.env.PGPASSWORD || 'postgres',
        database: process.env.PGDATABASE || 'jarvisgiveaway',
      }
);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS branches (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  location TEXT,
  contact_person TEXT,
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  icon TEXT DEFAULT '🎁',
  category TEXT,
  unit TEXT DEFAULT 'pcs',
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Items sent from the main office to a branch
CREATE TABLE IF NOT EXISTS allocations (
  id SERIAL PRIMARY KEY,
  branch_id INT NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  item_id INT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  quantity INT NOT NULL CHECK (quantity > 0),
  note TEXT,
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Items a branch gave to a customer
CREATE TABLE IF NOT EXISTS giveaways (
  id SERIAL PRIMARY KEY,
  branch_id INT NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  item_id INT NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  customer_address TEXT,
  quantity INT NOT NULL CHECK (quantity > 0),
  given_by TEXT,
  note TEXT,
  given_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Customers imported from the Jarvis main system
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT GENERATED ALWAYS AS (regexp_replace(lower(name), '[^a-z0-9ñ]+', '', 'g')) STORED,
  address TEXT,
  source TEXT,
  account_id BIGINT,
  blacklisted BOOLEAN NOT NULL DEFAULT false,
  sales INT NOT NULL DEFAULT 0,
  last_sale DATE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_key ON customers (name_key);

CREATE UNIQUE INDEX IF NOT EXISTS uq_branches_name ON branches (lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS uq_items_name ON items (lower(name));
CREATE INDEX IF NOT EXISTS idx_alloc_branch_item ON allocations(branch_id, item_id);
CREATE INDEX IF NOT EXISTS idx_give_branch_item ON giveaways(branch_id, item_id);
CREATE INDEX IF NOT EXISTS idx_give_date ON giveaways(given_at);

-- Who added each record (the worker types their name)
ALTER TABLE branches    ADD COLUMN IF NOT EXISTS added_by TEXT;
ALTER TABLE items       ADD COLUMN IF NOT EXISTS added_by TEXT;
ALTER TABLE allocations ADD COLUMN IF NOT EXISTS added_by TEXT;
ALTER TABLE customers   ADD COLUMN IF NOT EXISTS added_by TEXT;
ALTER TABLE customers   ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;
ALTER TABLE customers   ALTER COLUMN created_at SET DEFAULT now();
`;

const STARTER_ITEMS = [
  ['Calendar', '📅', 'Print', 'pcs'],
  ['Umbrella', '☂️', 'Merchandise', 'pcs'],
  ['T-Shirt', '👕', 'Apparel', 'pcs'],
  ['Mug', '☕', 'Merchandise', 'pcs'],
  ['Ballpen', '🖊️', 'Office', 'pcs'],
  ['Tote Bag', '👜', 'Merchandise', 'pcs'],
  ['Cap', '🧢', 'Apparel', 'pcs'],
  ['Hand Fan', '🪭', 'Merchandise', 'pcs'],
];

async function init(retries = 20) {
  for (let i = 1; i <= retries; i++) {
    try {
      await pool.query('SELECT 1');
      break;
    } catch (err) {
      if (i === retries) throw err;
      console.log(`Waiting for database... (${i}/${retries})`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  await pool.query(SCHEMA);
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM items');
  if (rows[0].n === 0) {
    for (const [name, icon, category, unit] of STARTER_ITEMS) {
      await pool.query('INSERT INTO items (name, icon, category, unit) VALUES ($1,$2,$3,$4)', [name, icon, category, unit]);
    }
    console.log('Added starter giveaway items.');
  }
  const c = await pool.query('SELECT COUNT(*)::int AS n FROM customers');
  if (c.rows[0].n === 0) {
    const n = await require('./customers').importCustomers(pool);
    if (n) console.log(`Imported ${n} customers from data/customers.csv.`);
  }
  // Names typed when giving (not from Jarvis) also belong in the customer list
  await pool.query(`
    INSERT INTO customers (name, source, added_by, created_at)
    SELECT DISTINCT ON (k) customer_name, 'Added here', given_by, given_at FROM (
      SELECT customer_name, given_by, given_at,
        regexp_replace(lower(customer_name), '[^a-z0-9ñ]+', '', 'g') AS k
      FROM giveaways) g
    WHERE length(k) >= 2
    ORDER BY k, given_at
    ON CONFLICT (name_key) DO NOTHING`);
}

module.exports = { pool, init, TZ };
