import crypto from 'node:crypto';

const SESSION_COOKIE = 'kutuphane_sid';
const SESSION_TTL_DAYS = 7;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      map[k] = decodeURIComponent(v);
    } catch {
      map[k] = v;
    }
  }
  return map;
}

export function createSession(db, accountId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, account_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    accountId,
    expiresAt
  );
  // Clean up expired sessions periodically
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
  return { token, expiresAt };
}

export function deleteSession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function setSessionCookie(res, token) {
  const maxAge = SESSION_TTL_DAYS * 86400;
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
  );
}

export function clearSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

export function getSessionAccount(db, req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  const row = db
    .prepare(
      `SELECT s.token, s.expires_at, a.id, a.username, a.display_name, a.role
       FROM sessions s
       JOIN accounts a ON a.id = s.account_id
       WHERE s.token = ?`
    )
    .get(token);

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    deleteSession(db, token);
    return null;
  }

  return {
    token: row.token,
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    role: row.role,
  };
}

export function createAuthMiddleware(db) {
  const requireAuth = (req, res, next) => {
    const account = getSessionAccount(db, req);
    if (!account) {
      return res.status(401).json({ error: 'Oturum açmanız gerekiyor.' });
    }
    req.account = account;
    next();
  };

  const requireTeacher = (req, res, next) => {
    const account = getSessionAccount(db, req);
    if (!account) {
      return res.status(401).json({ error: 'Oturum açmanız gerekiyor.' });
    }
    if (account.role !== 'teacher') {
      return res.status(403).json({
        error: 'Bu işlem için öğretmen yetkisi gerekiyor.',
      });
    }
    req.account = account;
    next();
  };

  return { requireAuth, requireTeacher };
}
