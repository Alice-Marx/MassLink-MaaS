import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { db, error, get, run, transaction } from './store.js';

const file = process.env.MASSLINK_AUTH_FILE;
const credentials = file ? readFileSync(file, 'utf8').trimEnd() : null;
if (file && !/^[^:\r\n]{1,100}:[^\r\n]{12,256}$/.test(credentials)) {
  throw new Error('MASSLINK_AUTH_FILE must contain one username:password line');
}

const cookieName = 'masslink_session';
const sessionMs = 12 * 60 * 60_000;
const attemptMs = 10 * 60_000;
const maxAttempts = 8;
const secure = process.env.MASSLINK_COOKIE_SECURE !== '0';
const proxy = process.env.MASSLINK_AUTH_PROXY;
const digest = (value) => createHash('sha256').update(value).digest();
const key = credentials ? digest(credentials) : null;
const username = credentials?.split(':', 1)[0] ?? null;

if (key) db.exec(`
  CREATE TABLE IF NOT EXISTS operator_sessions (
    id TEXT PRIMARY KEY, expires INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS operator_sessions_expiry ON operator_sessions(expires);
  CREATE TABLE IF NOT EXISTS operator_login_attempts (
    address TEXT PRIMARY KEY, failures INTEGER NOT NULL, expires INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS operator_login_attempts_expiry ON operator_login_attempts(expires);
`);

function cookie(token, base, seconds) {
  return cookieName + '=' + token + '; Path=' + base + '; Max-Age=' + seconds
    + '; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '');
}

function sessionId(req) {
  const token = req.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? sessionKey(token) : null;
}

function sessionKey(token) {
  return createHmac('sha256', key).update(token).digest('hex');
}

function clientAddress(req) {
  const address = req.socket.remoteAddress?.replace(/^::ffff:/, '') || 'unknown';
  if (address !== proxy) return address;
  const forwarded = req.headers['x-forwarded-for']?.split(',').at(-1)?.trim();
  return isIP(forwarded ?? '') ? forwarded : address;
}

export function session(req) {
  if (!key) return { authenticated: true, required: false, username: null };
  const id = sessionId(req);
  const active = Boolean(id && get('SELECT 1 FROM operator_sessions WHERE id=? AND expires>?', id, Date.now()));
  return { authenticated: active, required: true, username: active ? username : null };
}

export function login(req, res, body, base) {
  if (!key) return session(req);
  const address = clientAddress(req);
  const now = Date.now();
  const attempt = get('SELECT failures,expires FROM operator_login_attempts WHERE address=? AND expires>?', address, now);
  if (attempt?.failures >= maxAttempts) {
    const retry = Math.ceil((attempt.expires - now) / 1000);
    res.setHeader('Retry-After', retry);
    throw error('尝试次数过多，请在约 ' + Math.ceil(retry / 60) + ' 分钟后重试。', 429);
  }

  const user = typeof body.username === 'string' && body.username.length <= 100 ? body.username.trim() : '';
  const password = typeof body.password === 'string' && body.password.length <= 256 ? body.password : '';
  if (!user || user.includes(':') || !password || !timingSafeEqual(key, digest(user + ':' + password))) {
    transaction(() => {
      run('DELETE FROM operator_login_attempts WHERE expires<=?', now);
      run(`INSERT INTO operator_login_attempts VALUES(?,1,?)
           ON CONFLICT(address) DO UPDATE SET failures=failures+1`, address, now + attemptMs);
    });
    throw error('账号或密码有误，请检查后重试。', 401);
  }

  const token = randomBytes(32).toString('base64url');
  transaction(() => {
    run('DELETE FROM operator_login_attempts WHERE address=? OR expires<=?', address, now);
    run('DELETE FROM operator_sessions WHERE expires<=? OR id=?', now, sessionId(req));
    run('INSERT INTO operator_sessions VALUES(?,?)', sessionKey(token), now + sessionMs);
  });
  res.setHeader('Set-Cookie', cookie(token, base, sessionMs / 1000));
  return { authenticated: true, required: true, username };
}

export function logout(req, res, base) {
  if (key) {
    const id = sessionId(req);
    if (id) run('DELETE FROM operator_sessions WHERE id=?', id);
    res.setHeader('Set-Cookie', cookie('', base, 0));
  }
  return { authenticated: !key, required: Boolean(key), username: null };
}
