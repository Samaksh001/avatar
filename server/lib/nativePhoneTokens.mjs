import crypto from 'node:crypto';

export const ACCESS_TTL_SECONDS = 12 * 60 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;

export const newToken = () => crypto.randomBytes(32).toString('base64url');

export const hashToken = (token) => crypto.createHash('sha256').update(String(token ?? ''), 'utf8').digest('hex');

const isoAt = (ms) => new Date(ms).toISOString();
const seconds = (ms) => Math.floor(ms / 1000);

export function ensureTokenSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS native_phone_sessions (
      session_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      client TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      last_seen_at TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      ip_hash TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_native_phone_sessions_user ON native_phone_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_native_phone_sessions_exp ON native_phone_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS native_phone_refresh_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      session_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_native_phone_refresh_session ON native_phone_refresh_tokens(session_hash);
    CREATE INDEX IF NOT EXISTS idx_native_phone_refresh_exp ON native_phone_refresh_tokens(expires_at);
  `);
}

export function issueTokenPair(db, {
  userId, companyId, client = '', userAgent = '', ipHash = '', nowMs,
  accessTtlSeconds = ACCESS_TTL_SECONDS, refreshTtlSeconds = REFRESH_TTL_SECONDS,
}) {
  const accessToken = newToken();
  const refreshToken = newToken();
  const sessionHash = hashToken(accessToken);
  const accessExpires = seconds(nowMs) + accessTtlSeconds;
  db.prepare(`INSERT INTO native_phone_sessions (session_hash,user_id,company_id,client,created_at,expires_at,last_seen_at,user_agent,ip_hash)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(sessionHash, String(userId), String(companyId), String(client).slice(0, 64), isoAt(nowMs), accessExpires, isoAt(nowMs), String(userAgent).slice(0, 300), ipHash);
  db.prepare('INSERT INTO native_phone_refresh_tokens (token_hash,user_id,company_id,session_hash,created_at,expires_at) VALUES (?,?,?,?,?,?)')
    .run(hashToken(refreshToken), String(userId), String(companyId), sessionHash, isoAt(nowMs), seconds(nowMs) + refreshTtlSeconds);
  return { accessToken, refreshToken, expiresAtMs: accessExpires * 1000 };
}

export function findSession(db, accessToken, nowMs) {
  const token = String(accessToken || '');
  if (!token || token.length > 512) return null;
  const row = db.prepare('SELECT * FROM native_phone_sessions WHERE session_hash = ?').get(hashToken(token));
  if (!row) return null;
  if (Number(row.expires_at) <= seconds(nowMs)) {
    db.prepare('DELETE FROM native_phone_sessions WHERE session_hash = ?').run(row.session_hash);
    return null;
  }
  if (nowMs - (Date.parse(row.last_seen_at) || 0) > 5 * 60_000) {
    db.prepare('UPDATE native_phone_sessions SET last_seen_at = ? WHERE session_hash = ?').run(isoAt(nowMs), row.session_hash);
  }
  return row;
}

export function endSessionByToken(db, accessToken) {
  const token = String(accessToken || '');
  if (!token || token.length > 512) return false;
  const sessionHash = hashToken(token);
  const tx = db.transaction(() => {
    const gone = db.prepare('DELETE FROM native_phone_sessions WHERE session_hash = ?').run(sessionHash).changes;
    db.prepare('DELETE FROM native_phone_refresh_tokens WHERE session_hash = ?').run(sessionHash);
    return gone > 0;
  });
  return tx();
}

export function endAllSessionsForUser(db, userId) {
  const id = String(userId);
  db.prepare('DELETE FROM native_phone_refresh_tokens WHERE user_id = ?').run(id);
  return db.prepare('DELETE FROM native_phone_sessions WHERE user_id = ?').run(id).changes;
}

export function findRefresh(db, refreshToken) {
  const token = String(refreshToken || '');
  if (!token || token.length > 512) return null;
  return db.prepare('SELECT * FROM native_phone_refresh_tokens WHERE token_hash = ?').get(hashToken(token)) || null;
}

export function deleteRefresh(db, tokenHash) {
  db.prepare('DELETE FROM native_phone_refresh_tokens WHERE token_hash = ?').run(tokenHash);
}

export function rotateRefresh(db, row, params) {
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM native_phone_refresh_tokens WHERE token_hash = ?').run(row.token_hash);
    db.prepare('DELETE FROM native_phone_sessions WHERE session_hash = ?').run(row.session_hash);
    return issueTokenPair(db, { ...params, userId: row.user_id });
  });
  return tx();
}

export function purgeExpired(db, nowMs) {
  const now = seconds(nowMs);
  const sessions = db.prepare('DELETE FROM native_phone_sessions WHERE expires_at <= ?').run(now).changes;
  const refresh = db.prepare('DELETE FROM native_phone_refresh_tokens WHERE expires_at <= ?').run(now).changes;
  return { sessions, refresh };
}
