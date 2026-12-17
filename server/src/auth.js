// Sign-in for JarvisGiveaway.
// Workers come from data/workers.json (made from the HRIS by tools/extract_workers.py)
// and sign in with their HRIS username and password.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const WORKERS_PATH = path.join(__dirname, '..', 'data', 'workers.json');
const COOKIE = 'jg_session';
const SESSION_HOURS = 12; // one working day
const MAX_FAILS = 5; // wrong passwords before a short lock
const LOCK_MINUTES = 5;

const AUTH_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  full_name TEXT NOT NULL,
  department TEXT,
  position TEXT,
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  last_login TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username ON users (lower(username));

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
`;

/* ---------- ASP.NET Core Identity password hashes (the HRIS format) ---------- */
// v3: 0x01 | prf (uint32 BE) | iterations (uint32 BE) | salt length (uint32 BE) | salt | subkey
// v2: 0x00 | salt (16) | subkey (32), PBKDF2-HMAC-SHA1, 1000 iterations
const PRF = { 0: 'sha1', 1: 'sha256', 2: 'sha512' };

function verifyAspNetHash(password, hashB64) {
  let buf;
  try { buf = Buffer.from(String(hashB64 || ''), 'base64'); } catch { return false; }
  if (!buf.length) return false;
  let digest, iter, salt, subkey;
  if (buf[0] === 0x01 && buf.length >= 13) {
    digest = PRF[buf.readUInt32BE(1)];
    iter = buf.readUInt32BE(5);
    const saltLen = buf.readUInt32BE(9);
    if (!digest || saltLen < 8 || buf.length < 13 + saltLen + 16) return false;
    salt = buf.subarray(13, 13 + saltLen);
    subkey = buf.subarray(13 + saltLen);
  } else if (buf[0] === 0x00 && buf.length === 49) {
    digest = 'sha1'; iter = 1000;
    salt = buf.subarray(1, 17);
    subkey = buf.subarray(17);
  } else {
    return false;
  }
  const test = crypto.pbkdf2Sync(String(password), salt, iter, subkey.length, digest);
  return crypto.timingSafeEqual(test, subkey);
}

/* ---------- Load workers into the database ---------- */
async function syncWorkers(pool, file = WORKERS_PATH) {
  if (!fs.existsSync(file)) {
    console.log('No data/workers.json found — nobody can sign in yet.');
    return 0;
  }
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const names = [];
    for (const w of list) {
      if (!w.username || !w.password_hash) continue;
      names.push(w.username.toLowerCase());
      await client.query(`
        INSERT INTO users (username, full_name, department, position, password_hash, active)
        VALUES ($1,$2,$3,$4,$5,true)
        ON CONFLICT (lower(username)) DO UPDATE SET
          full_name=EXCLUDED.full_name, department=EXCLUDED.department, position=EXCLUDED.position,
          password_hash=EXCLUDED.password_hash, active=true`,
        [w.username, w.full_name || w.username, w.department || null, w.position || null, w.password_hash]);
    }
    // anyone no longer in the list can't sign in anymore
    await client.query('UPDATE users SET active=false WHERE NOT (lower(username) = ANY($1::text[]))', [names]);
    await client.query(`DELETE FROM sessions s USING users u WHERE u.id=s.user_id AND NOT u.active`);
    await client.query('COMMIT');
    return names.length;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function initAuth(pool) {
  await pool.query(AUTH_SCHEMA);
  await pool.query('DELETE FROM sessions WHERE expires_at < now()');
  const n = await syncWorkers(pool);
  if (n) console.log(`${n} workers can sign in.`);
}

/* ---------- Sessions (cookie) ---------- */
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

function setCookie(res, value, maxAgeSec) {
  res.setHeader('Set-Cookie',
    `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}`);
}

const publicUser = (u) => ({ id: u.id, username: u.username, full_name: u.full_name, department: u.department, position: u.position });

/* ---------- Too many wrong passwords ---------- */
const fails = new Map(); // key -> { count, until }
function lockedFor(key) {
  const f = fails.get(key);
  if (!f || !f.until) return 0;
  const left = f.until - Date.now();
  if (left <= 0) { fails.delete(key); return 0; }
  return Math.ceil(left / 60000);
}
function addFail(key) {
  const f = fails.get(key) || { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= MAX_FAILS) { f.until = Date.now() + LOCK_MINUTES * 60000; f.count = 0; }
  fails.set(key, f);
}

function mountAuth(app, pool, HttpError, wrap) {
  app.post('/api/auth/login', wrap(async (req, res) => {
    const username = String((req.body && req.body.username) || '').trim();
    const password = String((req.body && req.body.password) || '');
    if (!username || !password) throw new HttpError(400, 'Please type your username and password.');

    const key = username.toLowerCase();
    const mins = lockedFor(key);
    if (mins) throw new HttpError(429, `Too many wrong tries. Please wait ${mins} minute${mins > 1 ? 's' : ''} and try again.`);

    const u = (await pool.query('SELECT * FROM users WHERE lower(username)=lower($1) AND active', [username])).rows[0];
    if (!u || !verifyAspNetHash(password, u.password_hash)) {
      addFail(key);
      throw new HttpError(401, 'Wrong username or password. Use your HRIS username and password.');
    }
    fails.delete(key);

    const token = crypto.randomBytes(32).toString('base64url');
    await pool.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2, now() + ($3 || ' hours')::interval)`,
      [sha256(token), u.id, String(SESSION_HOURS)]);
    await pool.query('UPDATE users SET last_login=now() WHERE id=$1', [u.id]);
    setCookie(res, token, SESSION_HOURS * 3600);
    res.json(publicUser(u));
  }));

  app.post('/api/auth/logout', wrap(async (req, res) => {
    const token = readCookie(req, COOKIE);
    if (token) await pool.query('DELETE FROM sessions WHERE token_hash=$1', [sha256(token)]);
    setCookie(res, '', 0);
    res.json({ ok: true });
  }));

  // Everything under /api below this line needs a signed-in worker
  app.use('/api', wrap(async (req, res, next) => {
    if (req.path === '/health') return next();
    const token = readCookie(req, COOKIE);
    const u = token && (await pool.query(`
      SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.expires_at > now() AND u.active`, [sha256(token)])).rows[0];
    if (!u) throw new HttpError(401, 'Please sign in first.');
    req.user = publicUser(u);
    next();
  }));

  app.get('/api/auth/me', (req, res) => res.json(req.user));
}

module.exports = { initAuth, mountAuth, syncWorkers, verifyAspNetHash };

// Run by hand after updating data/workers.json: node src/auth.js
if (require.main === module) {
  require('dotenv').config();
  const { pool } = require('./db');
  pool.query(AUTH_SCHEMA)
    .then(() => syncWorkers(pool))
    .then((n) => { console.log(`${n} workers can sign in.`); return pool.end(); })
    .catch((e) => { console.error(e.message); process.exit(1); });
}
