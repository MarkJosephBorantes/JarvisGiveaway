// Customer list imported from the Jarvis main system (jarvissystem SQL dump).
// The list lives in server/data/customers.csv (made by tools/extract_customers.py).
const fs = require('fs');
const path = require('path');

const CSV_PATH = path.join(__dirname, '..', 'data', 'customers.csv');

function parseCSV(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.length > 1);
}

// Insert/refresh customers from the CSV. Safe to run again: matches on name_key.
async function importCustomers(pool, file = CSV_PATH) {
  if (!fs.existsSync(file)) return 0;
  const [head, ...all] = parseCSV(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  // keep one row per normalized name (same rule as the database's name_key)
  const seen = new Set();
  const data = all.filter((r) => {
    const k = String(r[head.indexOf('name')] || '').toLowerCase().replace(/[^a-z0-9ñ]+/g, '');
    if (k.length < 2 || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const col = (n) => head.indexOf(n);
  const I = { name: col('name'), address: col('address'), source: col('source'), account: col('account_id'), black: col('blacklisted'), sales: col('sales'), last: col('last_sale') };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const size = 1000;
    for (let i = 0; i < data.length; i += size) {
      const chunk = data.slice(i, i + size);
      const vals = [];
      const params = [];
      chunk.forEach((r, j) => {
        const b = j * 7;
        vals.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7})`);
        params.push(
          r[I.name].trim(),
          r[I.address] || null,
          r[I.source] || null,
          r[I.account] ? Number(r[I.account]) : null,
          r[I.black] === '1',
          Number(r[I.sales] || 0),
          r[I.last] || null
        );
      });
      await client.query(`
        INSERT INTO customers (name, address, source, account_id, blacklisted, sales, last_sale)
        VALUES ${vals.join(',')}
        ON CONFLICT (name_key) DO UPDATE SET
          address = EXCLUDED.address, source = EXCLUDED.source, account_id = EXCLUDED.account_id,
          blacklisted = EXCLUDED.blacklisted, sales = EXCLUDED.sales, last_sale = EXCLUDED.last_sale`, params);
    }
    await client.query('COMMIT');
    return data.length;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { importCustomers, CSV_PATH };

// Run by hand: node src/customers.js [path/to/customers.csv]
if (require.main === module) {
  require('dotenv').config();
  const { pool, init } = require('./db');
  init()
    .then(() => importCustomers(pool, process.argv[2] || CSV_PATH))
    .then((n) => { console.log(`Imported/updated ${n} customers.`); return pool.end(); })
    .catch((e) => { console.error(e.message); process.exit(1); });
}
