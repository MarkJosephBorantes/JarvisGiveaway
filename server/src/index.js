require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const { pool, init, TZ } = require('./db');
const { initAuth, mountAuth } = require('./auth');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const toInt = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
};
const clean = (v) => (typeof v === 'string' ? v.trim() : v) || null;
// Name of the signed-in worker who is adding the record
const addedBy = (req) => req.user.full_name;
const nameKeyOf = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9ñ]+/g, '');
const localDate = (col) => `(${col} AT TIME ZONE '${TZ}')::date`;

const REMAINING_SQL = `
  SELECT
    (SELECT COALESCE(SUM(quantity),0) FROM allocations WHERE branch_id=$1 AND item_id=$2)::int -
    (SELECT COALESCE(SUM(quantity),0) FROM giveaways  WHERE branch_id=$1 AND item_id=$2)::int AS remaining`;

app.get('/api/health', wrap(async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true });
}));

// Sign in / sign out. Every route after this needs a signed-in worker.
mountAuth(app, pool, HttpError, wrap);

/* ---------------- Dashboard ---------------- */
app.get('/api/dashboard', wrap(async (req, res) => {
  const totals = (await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM branches)::int AS branches,
      (SELECT COUNT(*) FROM items)::int AS items,
      (SELECT COALESCE(SUM(quantity),0) FROM allocations)::int AS sent,
      (SELECT COALESCE(SUM(quantity),0) FROM giveaways)::int AS given,
      (SELECT COUNT(*) FROM giveaways)::int AS customers,
      (SELECT COALESCE(SUM(quantity),0) FROM giveaways
         WHERE ${localDate('given_at')} = ${localDate('now()')})::int AS today
  `)).rows[0];
  totals.remaining = totals.sent - totals.given;

  const branches = (await pool.query(`
    SELECT b.id, b.name,
      COALESCE(a.qty,0)::int AS received, COALESCE(g.qty,0)::int AS given,
      (COALESCE(a.qty,0)-COALESCE(g.qty,0))::int AS remaining
    FROM branches b
    LEFT JOIN (SELECT branch_id, SUM(quantity) qty FROM allocations GROUP BY branch_id) a ON a.branch_id=b.id
    LEFT JOIN (SELECT branch_id, SUM(quantity) qty FROM giveaways GROUP BY branch_id) g ON g.branch_id=b.id
    ORDER BY b.name`)).rows;

  const topItems = (await pool.query(`
    SELECT i.id, i.name, i.icon, SUM(g.quantity)::int AS given
    FROM giveaways g JOIN items i ON i.id=g.item_id
    GROUP BY i.id ORDER BY given DESC LIMIT 6`)).rows;

  const recent = (await pool.query(`
    SELECT g.id, g.customer_name, g.quantity, g.given_at, g.given_by, b.name AS branch_name, i.name AS item_name, i.icon
    FROM giveaways g JOIN branches b ON b.id=g.branch_id JOIN items i ON i.id=g.item_id
    ORDER BY g.given_at DESC, g.id DESC LIMIT 7`)).rows;

  const lowStock = (await pool.query(`
    SELECT * FROM (
      SELECT b.name AS branch_name, i.name AS item_name, i.icon,
        (COALESCE(a.qty,0)-COALESCE(g.qty,0))::int AS remaining
      FROM (SELECT branch_id,item_id,SUM(quantity) qty FROM allocations GROUP BY 1,2) a
      JOIN branches b ON b.id=a.branch_id JOIN items i ON i.id=a.item_id
      LEFT JOIN (SELECT branch_id,item_id,SUM(quantity) qty FROM giveaways GROUP BY 1,2) g
        ON g.branch_id=a.branch_id AND g.item_id=a.item_id
    ) s WHERE remaining <= 5 ORDER BY remaining, branch_name LIMIT 8`)).rows;

  res.json({ totals, branches, topItems, recent, lowStock });
}));

/* ---------------- Branches ---------------- */
app.get('/api/branches', wrap(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT b.*,
      COALESCE(a.qty,0)::int AS received, COALESCE(g.qty,0)::int AS given,
      (COALESCE(a.qty,0)-COALESCE(g.qty,0))::int AS remaining, COALESCE(g.cnt,0)::int AS customers
    FROM branches b
    LEFT JOIN (SELECT branch_id, SUM(quantity) qty FROM allocations GROUP BY branch_id) a ON a.branch_id=b.id
    LEFT JOIN (SELECT branch_id, SUM(quantity) qty, COUNT(*) cnt FROM giveaways GROUP BY branch_id) g ON g.branch_id=b.id
    ORDER BY b.name`);
  res.json(rows);
}));

app.post('/api/branches', wrap(async (req, res) => {
  const { name, location, contact_person, phone } = req.body;
  if (!clean(name)) throw new HttpError(400, 'Please type the branch name.');
  const who = addedBy(req);
  const { rows } = await pool.query(
    'INSERT INTO branches (name, location, contact_person, phone, added_by) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [clean(name), clean(location), clean(contact_person), clean(phone), who]
  );
  res.status(201).json(rows[0]);
}));

app.put('/api/branches/:id', wrap(async (req, res) => {
  const { name, location, contact_person, phone } = req.body;
  if (!clean(name)) throw new HttpError(400, 'Please type the branch name.');
  const { rows } = await pool.query(
    'UPDATE branches SET name=$1, location=$2, contact_person=$3, phone=$4 WHERE id=$5 RETURNING *',
    [clean(name), clean(location), clean(contact_person), clean(phone), toInt(req.params.id)]
  );
  if (!rows[0]) throw new HttpError(404, 'Branch not found.');
  res.json(rows[0]);
}));

app.delete('/api/branches/:id', wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM branches WHERE id=$1', [toInt(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Branch not found.');
  res.json({ ok: true });
}));

/* ---------------- Items ---------------- */
app.get('/api/items', wrap(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT i.*,
      COALESCE(a.qty,0)::int AS sent, COALESCE(g.qty,0)::int AS given,
      (COALESCE(a.qty,0)-COALESCE(g.qty,0))::int AS remaining
    FROM items i
    LEFT JOIN (SELECT item_id, SUM(quantity) qty FROM allocations GROUP BY item_id) a ON a.item_id=i.id
    LEFT JOIN (SELECT item_id, SUM(quantity) qty FROM giveaways GROUP BY item_id) g ON g.item_id=i.id
    ORDER BY i.name`);
  res.json(rows);
}));

function itemValues(body) {
  const { name, icon, category, unit, description } = body;
  if (!clean(name)) throw new HttpError(400, 'Please type the item name.');
  return [clean(name), clean(icon) || '🎁', clean(category), clean(unit) || 'pcs', clean(description)];
}

app.post('/api/items', wrap(async (req, res) => {
  const values = itemValues(req.body);
  const { rows } = await pool.query(
    'INSERT INTO items (name, icon, category, unit, description, added_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [...values, addedBy(req)]
  );
  res.status(201).json(rows[0]);
}));

app.put('/api/items/:id', wrap(async (req, res) => {
  const { rows } = await pool.query(
    'UPDATE items SET name=$1, icon=$2, category=$3, unit=$4, description=$5 WHERE id=$6 RETURNING *',
    [...itemValues(req.body), toInt(req.params.id)]
  );
  if (!rows[0]) throw new HttpError(404, 'Item not found.');
  res.json(rows[0]);
}));

app.delete('/api/items/:id', wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM items WHERE id=$1', [toInt(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Item not found.');
  res.json({ ok: true });
}));

/* ---------------- Customers (from the Jarvis main system) ---------------- */
// Search while typing. Every typed word must appear in the name, in any order.
app.get('/api/customers/search', wrap(async (req, res) => {
  const q = String(req.query.q || '').toLowerCase().trim();
  const words = q.replace(/[^a-z0-9ñ]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return res.json([]);
  const key = words.join('');
  const params = [key];
  const wordConds = words.map((w) => { params.push(`%${w}%`); return `lower(name) LIKE $${params.length}`; });
  const { rows } = await pool.query(`
    SELECT id, name, address, source, blacklisted, sales, to_char(last_sale, 'YYYY-MM-DD') AS last_sale
    FROM customers
    WHERE (${wordConds.join(' AND ')}) OR name_key LIKE '%' || $1 || '%'
    ORDER BY (name_key LIKE $1 || '%') DESC, sales DESC, name
    LIMIT 8`, params);
  res.json(rows);
}));

app.get('/api/customers/count', wrap(async (req, res) => {
  res.json((await pool.query('SELECT COUNT(*)::int AS n FROM customers')).rows[0]);
}));

// Giveaway summary per customer (matched by name, same rule as the anti multi-giveaway check)
const GIVEN_CTE = `
  WITH g AS (
    SELECT regexp_replace(lower(g.customer_name), '[^a-z0-9ñ]+', '', 'g') AS k,
      MAX(g.given_at) AS last_given, SUM(g.quantity)::int AS items_given,
      (array_agg(b.name ORDER BY g.given_at DESC))[1] AS given_branch
    FROM giveaways g JOIN branches b ON b.id=g.branch_id
    GROUP BY 1)`;

// Customer list: search + filter + 50 per page
app.get('/api/customers', wrap(async (req, res) => {
  const PAGE = 50;
  const page = Math.max(1, toInt(req.query.page) || 1);
  const status = String(req.query.status || 'all');
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const where = [];
  const words = String(req.query.q || '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 6);
  for (const w of words) {
    const n = p(`%${w}%`);
    where.push(`(c.name_key LIKE ${n} OR lower(COALESCE(c.address,'')) LIKE ${n})`);
  }
  if (status === 'received') where.push('g.k IS NOT NULL');
  if (status === 'not_received') where.push('g.k IS NULL');
  if (status === 'blacklisted') where.push('c.blacklisted');
  if (status === 'added') where.push(`c.source = 'Added here'`);
  const order = status === 'received' ? 'g.last_given DESC, c.name_key'
    : status === 'added' ? 'c.created_at DESC NULLS LAST, c.name_key'
    : 'c.name_key, c.name';
  const W = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const { rows } = await pool.query(`${GIVEN_CTE}
    SELECT c.id, c.name, c.address, c.source, c.blacklisted, c.sales,
      to_char(c.last_sale, 'YYYY-MM-DD') AS last_sale, c.added_by, c.created_at,
      g.last_given, g.items_given, g.given_branch, COUNT(*) OVER()::int AS total
    FROM customers c LEFT JOIN g ON g.k = c.name_key
    ${W}
    ORDER BY ${order}
    LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, params);

  const counts = (await pool.query(`${GIVEN_CTE}
    SELECT COUNT(*)::int AS all, COUNT(g.k)::int AS received,
      (COUNT(*) - COUNT(g.k))::int AS not_received,
      COUNT(*) FILTER (WHERE c.blacklisted)::int AS blacklisted,
      COUNT(*) FILTER (WHERE c.source = 'Added here')::int AS added
    FROM customers c LEFT JOIN g ON g.k = c.name_key`)).rows[0];

  res.json({ rows: rows.map(({ total, ...r }) => r), total: rows[0] ? rows[0].total : 0, page, pageSize: PAGE, counts });
}));

// One customer + every giveaway they received
app.get('/api/customers/:id(\\d+)', wrap(async (req, res) => {
  const c = (await pool.query(`
    SELECT id, name, name_key, address, source, blacklisted, sales, to_char(last_sale, 'YYYY-MM-DD') AS last_sale, added_by, created_at
    FROM customers WHERE id=$1`, [toInt(req.params.id)])).rows[0];
  if (!c) throw new HttpError(404, 'Customer not found.');
  const giveaways = (await pool.query(`
    SELECT g.id, g.given_at, g.quantity, g.given_by, b.name AS branch_name, i.name AS item_name
    FROM giveaways g JOIN branches b ON b.id=g.branch_id JOIN items i ON i.id=g.item_id
    WHERE regexp_replace(lower(g.customer_name), '[^a-z0-9ñ]+', '', 'g') = $1
    ORDER BY g.given_at DESC, g.id DESC`, [c.name_key])).rows;
  delete c.name_key;
  res.json({ ...c, giveaways });
}));

app.post('/api/customers', wrap(async (req, res) => {
  const name = clean(req.body.name);
  if (!name || nameKeyOf(name).length < 2) throw new HttpError(400, "Please type the customer's name.");
  const { rows } = await pool.query(`
    INSERT INTO customers (name, address, source, added_by, created_at)
    VALUES ($1,$2,'Added here',$3,now())
    ON CONFLICT (name_key) DO NOTHING RETURNING *`,
    [name, clean(req.body.address), addedBy(req)]);
  if (!rows[0]) throw new HttpError(409, `${name} is already in the customer list.`);
  res.status(201).json(rows[0]);
}));

// Only address and blacklist can change. The name stays, because giveaways are matched by name.
app.put('/api/customers/:id(\\d+)', wrap(async (req, res) => {
  const { rows } = await pool.query(
    'UPDATE customers SET address=$1, blacklisted=$2 WHERE id=$3 RETURNING *',
    [clean(req.body.address), !!req.body.blacklisted, toInt(req.params.id)]);
  if (!rows[0]) throw new HttpError(404, 'Customer not found.');
  res.json(rows[0]);
}));

/* ---------------- Stock per branch ---------------- */
app.get('/api/stock', wrap(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT b.id AS branch_id, b.name AS branch_name, i.id AS item_id, i.name AS item_name,
      i.icon, i.unit, i.category,
      COALESCE(a.qty,0)::int AS received, COALESCE(g.qty,0)::int AS given,
      (COALESCE(a.qty,0)-COALESCE(g.qty,0))::int AS remaining,
      last.added_by AS last_sent_by, last.allocated_at AS last_sent_at
    FROM branches b CROSS JOIN items i
    LEFT JOIN (SELECT branch_id,item_id,SUM(quantity) qty FROM allocations GROUP BY 1,2) a
      ON a.branch_id=b.id AND a.item_id=i.id
    LEFT JOIN LATERAL (
      SELECT added_by, allocated_at FROM allocations x
      WHERE x.branch_id=b.id AND x.item_id=i.id
      ORDER BY allocated_at DESC, id DESC LIMIT 1
    ) last ON true
    LEFT JOIN (SELECT branch_id,item_id,SUM(quantity) qty FROM giveaways GROUP BY 1,2) g
      ON g.branch_id=b.id AND g.item_id=i.id
    WHERE (a.qty IS NOT NULL OR g.qty IS NOT NULL)
      AND ($1::int IS NULL OR b.id = $1::int)
    ORDER BY b.name, i.name`, [toInt(req.query.branch_id)]);
  res.json(rows);
}));

/* ---------------- Deliveries to branches ---------------- */
app.get('/api/allocations', wrap(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT a.*, b.name AS branch_name, i.name AS item_name, i.icon, i.unit
    FROM allocations a JOIN branches b ON b.id=a.branch_id JOIN items i ON i.id=a.item_id
    WHERE ($1::int IS NULL OR a.branch_id=$1::int) AND ($2::int IS NULL OR a.item_id=$2::int)
    ORDER BY a.allocated_at DESC, a.id DESC LIMIT 1000`,
    [toInt(req.query.branch_id), toInt(req.query.item_id)]);
  res.json(rows);
}));

// Send one or more items to a branch at once
app.post('/api/allocations', wrap(async (req, res) => {
  const branchId = toInt(req.body.branch_id);
  const lines = (Array.isArray(req.body.lines) ? req.body.lines : [])
    .map((l) => ({ item_id: toInt(l.item_id), quantity: toInt(l.quantity) }))
    .filter((l) => l.item_id && l.quantity > 0);
  if (!branchId) throw new HttpError(400, 'Please choose a branch.');
  if (!lines.length) throw new HttpError(400, 'Please type how many of at least one item to send.');
  const who = addedBy(req);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = [];
    for (const l of lines) {
      const { rows } = await client.query(
        'INSERT INTO allocations (branch_id, item_id, quantity, note, added_by) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [branchId, l.item_id, l.quantity, clean(req.body.note), who]
      );
      out.push(rows[0]);
    }
    await client.query('COMMIT');
    res.status(201).json(out);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}));

app.delete('/api/allocations/:id', wrap(async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM allocations WHERE id=$1', [toInt(req.params.id)]);
    const a = rows[0];
    if (!a) throw new HttpError(404, 'Delivery record not found.');
    await client.query('SELECT id FROM branches WHERE id=$1 FOR UPDATE', [a.branch_id]);
    const rem = (await client.query(REMAINING_SQL, [a.branch_id, a.item_id])).rows[0].remaining;
    if (rem - a.quantity < 0) {
      throw new HttpError(400, `Can't remove this delivery — some of these items were already given to customers. The branch only has ${Math.max(rem, 0)} of them left.`);
    }
    await client.query('DELETE FROM allocations WHERE id=$1', [a.id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}));

/* ---------------- Giveaways to customers ---------------- */
app.get('/api/giveaways', wrap(async (req, res) => {
  const where = [];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const { q, branch_id, item_id, from, to } = req.query;
  if (q && q.trim()) {
    const n = p(`%${q.trim()}%`);
    where.push(`(g.customer_name ILIKE ${n} OR g.customer_phone ILIKE ${n} OR g.customer_address ILIKE ${n} OR g.given_by ILIKE ${n})`);
  }
  if (toInt(branch_id)) where.push(`g.branch_id = ${p(toInt(branch_id))}`);
  if (toInt(item_id)) where.push(`g.item_id = ${p(toInt(item_id))}`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(from || '')) where.push(`${localDate('g.given_at')} >= ${p(from)}::date`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(to || '')) where.push(`${localDate('g.given_at')} <= ${p(to)}::date`);

  const { rows } = await pool.query(`
    SELECT g.*, b.name AS branch_name, i.name AS item_name, i.icon, i.unit
    FROM giveaways g JOIN branches b ON b.id=g.branch_id JOIN items i ON i.id=g.item_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY g.given_at DESC, g.id DESC LIMIT 2000`, params);
  res.json(rows);
}));

// ---- Anti multi-giveaway ----
// One giveaway per customer, in any branch, any day (no exceptions).
// Several items are saved together in one giveaway.
// Same customer = same name, ignoring capitals, spaces, dots and dashes (Mark = MARK = MaRk = "mark.").

async function findPrevious(db, name) {
  const key = nameKeyOf(name);
  if (!key) return [];
  const { rows } = await db.query(`
    SELECT g.customer_name, g.given_at, g.quantity, b.name AS branch_name, i.name AS item_name
    FROM giveaways g JOIN branches b ON b.id=g.branch_id JOIN items i ON i.id=g.item_id
    WHERE regexp_replace(lower(g.customer_name), '[^a-z0-9ñ]+', '', 'g') = $1
    ORDER BY g.given_at DESC LIMIT 10`, [key]);
  return rows;
}

// Similar names: every word of one name is inside the other
// e.g. "mark joseph" and "Mark Joseph Borantes". Needs 2+ words to avoid matching every "Mark".
const wordsOf = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim().split(/\s+/).filter(Boolean);

async function findSimilar(db, name) {
  const words = wordsOf(name);
  if (words.length < 2) return [];
  const { rows } = await db.query(`
    SELECT DISTINCT ON (k) customer_name, branch_name, given_at FROM (
      SELECT g.customer_name, b.name AS branch_name, g.given_at,
        regexp_replace(lower(g.customer_name), '[^a-z0-9ñ]+', '', 'g') AS k,
        regexp_split_to_array(trim(regexp_replace(lower(g.customer_name), '[^a-z0-9ñ]+', ' ', 'g')), '\\s+') AS w
      FROM giveaways g JOIN branches b ON b.id=g.branch_id
    ) x
    WHERE k <> $2 AND cardinality(w) >= 2 AND (w @> $1::text[] OR w <@ $1::text[])
    ORDER BY k, given_at DESC LIMIT 5`, [words, nameKeyOf(name)]);
  return rows;
}

// Live check while typing the customer's name
app.get('/api/giveaways/check', wrap(async (req, res) => {
  const previous = await findPrevious(pool, req.query.name);
  const similar = previous.length ? [] : await findSimilar(pool, req.query.name);
  res.json({ alreadyReceived: previous.length > 0, previous, similar });
}));

// Save a giveaway: one customer, one or more items
app.post('/api/giveaways', wrap(async (req, res) => {
  const branchId = toInt(req.body.branch_id);
  const name = clean(req.body.customer_name);
  const raw = Array.isArray(req.body.lines) ? req.body.lines : [{ item_id: req.body.item_id, quantity: req.body.quantity }];
  // merge repeated items
  const merged = new Map();
  for (const l of raw) {
    const id = toInt(l.item_id);
    const q = toInt(l.quantity);
    if (id && q > 0) merged.set(id, (merged.get(id) || 0) + q);
  }
  const lines = [...merged].map(([item_id, quantity]) => ({ item_id, quantity }));

  if (!branchId) throw new HttpError(400, 'Please choose a branch.');
  if (!lines.length) throw new HttpError(400, 'Please add at least one item to give.');
  if (!name) throw new HttpError(400, "Please type the customer's name.");
  const who = addedBy(req);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // lock the branch row so two people can't give the last item at the same time
    const b = await client.query('SELECT id FROM branches WHERE id=$1 FOR UPDATE', [branchId]);
    if (!b.rows[0]) throw new HttpError(404, 'Branch not found.');

    await client.query('SELECT pg_advisory_xact_lock(918273)'); // one giveaway check at a time
    const previous = await findPrevious(client, name);
    if (previous.length) {
      const err = new HttpError(409, `${previous[0].customer_name} already received a giveaway.`);
      err.code = 'ALREADY_RECEIVED';
      err.details = previous;
      throw err;
    }

    const saved = [];
    for (const l of lines) {
      const info = (await client.query('SELECT name FROM items WHERE id=$1', [l.item_id])).rows[0];
      if (!info) throw new HttpError(404, 'Item not found.');
      const rem = (await client.query(REMAINING_SQL, [branchId, l.item_id])).rows[0].remaining;
      if (rem < l.quantity) {
        throw new HttpError(400, rem <= 0
          ? `This branch has no more ${info.name}. Send more to the branch first.`
          : `This branch only has ${rem} ${info.name} left.`);
      }
      const { rows } = await client.query(
        `INSERT INTO giveaways (branch_id, item_id, customer_name, quantity, given_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [branchId, l.item_id, name, l.quantity, who]
      );
      saved.push(rows[0]);
    }
    // a new name typed here is added to the customer list
    if (nameKeyOf(name).length >= 2) {
      await client.query(`
        INSERT INTO customers (name, source, added_by, created_at) VALUES ($1,'Added here',$2,now())
        ON CONFLICT (name_key) DO NOTHING`, [name, who]);
    }
    await client.query('COMMIT');
    res.status(201).json(saved);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}));

app.delete('/api/giveaways/:id', wrap(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM giveaways WHERE id=$1', [toInt(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Record not found.');
  res.json({ ok: true });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

/* ---------------- Serve the React app (production) ---------------- */
const staticDir = [path.join(__dirname, '..', 'public'), path.join(__dirname, '..', '..', 'client', 'dist')]
  .find((d) => fs.existsSync(path.join(d, 'index.html')));
if (staticDir) {
  app.use(express.static(staticDir));
  app.get('*', (req, res) => res.sendFile(path.join(staticDir, 'index.html')));
}

app.use((err, req, res, next) => {
  if (err.status) return res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
  if (err.code === '23505') return res.status(409).json({ error: 'That name is already used. Please choose a different name.' });
  if (err.code === '23503') return res.status(409).json({ error: "This is already used in delivery or giveaway records, so it can't be deleted." });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
});

const PORT = Number(process.env.PORT || 5490);
init()
  .then(() => initAuth(pool))
  .then(() => app.listen(PORT, () => console.log(`JarvisGiveaway running on http://localhost:${PORT}`)))
  .catch((err) => {
    console.error('Could not connect to the database:', err.message);
    process.exit(1);
  });
