import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { IncomingMessage } from 'http';
import type { Request, Response, NextFunction } from 'express';

const AUTH_FILE_PATH = path.resolve(process.cwd(), 'server/data/auth.json');
const SESSION_COOKIE_NAME = 'rafiq_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days persistent login

interface StoredSession {
  tokenHash: string;
  username: string;
  createdAt: number;
  expiresAt: number;
}

interface AuthStore {
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
  sessions: StoredSession[];
}

function hashPassword(password: string, saltHex: string): Promise<string> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, Buffer.from(saltHex, 'hex'), 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey.toString('hex'));
    });
  });
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function loadStore(): AuthStore | null {
  try {
    if (!fs.existsSync(AUTH_FILE_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(AUTH_FILE_PATH, 'utf8')) as AuthStore;
    if (!raw?.username || !raw?.salt || !raw?.passwordHash) return null;
    raw.sessions = Array.isArray(raw.sessions)
      ? raw.sessions.filter((s) => s.expiresAt > Date.now())
      : [];
    return raw;
  } catch {
    return null;
  }
}

function saveStore(store: AuthStore): void {
  const dir = path.dirname(AUTH_FILE_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${AUTH_FILE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, AUTH_FILE_PATH);
}

// Optional environment-configured credentials override file-based account
function getEnvCredentials(): { username: string; password: string } | null {
  const username = (process.env.RAFIQ_USERNAME || '').trim();
  const password = process.env.RAFIQ_PASSWORD || '';
  if (username && password) {
    return { username, password };
  }
  return null;
}

// In-memory sessions strictly when credentials come from env vars
const envSessions = new Map<string, { username: string; expiresAt: number }>();

export function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function isAuthConfigured(): boolean {
  return Boolean(getEnvCredentials() || loadStore());
}

export function getSessionFromRequest(req: IncomingMessage): { username: string } | null {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken || rawToken.length < 32) return null;
  const tokenHash = hashToken(rawToken);

  if (getEnvCredentials()) {
    const entry = envSessions.get(tokenHash);
    if (!entry || entry.expiresAt <= Date.now()) {
      envSessions.delete(tokenHash);
      return null;
    }
    return { username: entry.username };
  }

  const store = loadStore();
  if (!store) return null;
  const session = store.sessions.find(
    (s) => s.expiresAt > Date.now() && timingSafeHexEqual(s.tokenHash, tokenHash)
  );
  return session ? { username: session.username } : null;
}

export function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const isHttps =
    req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  const attrs = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export async function verifyCredentials(
  usernameInput: string,
  passwordInput: string
): Promise<boolean> {
  const username = usernameInput.trim();
  if (!username || !passwordInput) return false;

  const envCreds = getEnvCredentials();
  if (envCreds) {
    const userBuf = Buffer.from(username, 'utf8');
    const envUserBuf = Buffer.from(envCreds.username, 'utf8');
    const passBuf = Buffer.from(passwordInput, 'utf8');
    const envPassBuf = Buffer.from(envCreds.password, 'utf8');
    const userMatch =
      userBuf.length === envUserBuf.length && crypto.timingSafeEqual(userBuf, envUserBuf);
    const passMatch =
      passBuf.length === envPassBuf.length && crypto.timingSafeEqual(passBuf, envPassBuf);
    return userMatch && passMatch;
  }

  const store = loadStore();
  if (!store) return false;
  if (store.username.toLowerCase() !== username.toLowerCase()) return false;
  const computed = await hashPassword(passwordInput, store.salt);
  return timingSafeHexEqual(computed, store.passwordHash);
}

export async function setupInitialAccount(
  usernameInput: string,
  passwordInput: string
): Promise<{ ok: boolean; error?: string; username?: string }> {
  if (isAuthConfigured()) {
    return { ok: false, error: 'الحساب مُعَدّ مسبقاً. يرجى تسجيل الدخول.' };
  }
  const username = usernameInput.trim();
  if (username.length < 2 || username.length > 40) {
    return { ok: false, error: 'يرجى إدخال اسم مستخدم صحيح (حرفان على الأقل).' };
  }
  if (passwordInput.length < 6) {
    return { ok: false, error: 'كلمة المرور يجب أن تتكون من 6 أحرف أو أرقام على الأقل.' };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = await hashPassword(passwordInput, salt);

  const store: AuthStore = {
    username,
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
    sessions: [],
  };
  saveStore(store);
  return { ok: true, username };
}

export function createSession(username: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  if (getEnvCredentials()) {
    envSessions.set(tokenHash, { username, expiresAt });
    return rawToken;
  }

  const store = loadStore();
  if (!store) {
    throw new Error('Auth store missing');
  }
  store.sessions = [
    ...store.sessions.filter((s) => s.expiresAt > now).slice(-12),
    { tokenHash, username, createdAt: now, expiresAt },
  ];
  saveStore(store);
  return rawToken;
}

export function revokeSession(req: Request): void {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);

  if (getEnvCredentials()) {
    envSessions.delete(tokenHash);
    return;
  }

  const store = loadStore();
  if (!store) return;
  store.sessions = store.sessions.filter(
    (s) => s.expiresAt > Date.now() && !timingSafeHexEqual(s.tokenHash, tokenHash)
  );
  saveStore(store);
}

export async function changePassword(
  req: Request,
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  if (getEnvCredentials()) {
    return {
      ok: false,
      error: 'كلمة المرور مضبوطة عبر إعدادات الخادم ولا يمكن تغييرها من داخل التطبيق.',
    };
  }
  const store = loadStore();
  if (!store) {
    return { ok: false, error: 'الحساب غير موجود.' };
  }
  if (!currentPassword) {
    return { ok: false, error: 'يرجى إدخال كلمة المرور الحالية.' };
  }
  if (newPassword.length < 6) {
    return { ok: false, error: 'كلمة المرور الجديدة يجب أن تتكون من 6 أحرف أو أرقام على الأقل.' };
  }

  const currentComputed = await hashPassword(currentPassword, store.salt);
  if (!timingSafeHexEqual(currentComputed, store.passwordHash)) {
    return { ok: false, error: 'كلمة المرور الحالية غير صحيحة.' };
  }

  const newSalt = crypto.randomBytes(16).toString('hex');
  const newHash = await hashPassword(newPassword, newSalt);
  const cookies = parseCookies(req.headers.cookie);
  const activeTokenHash = cookies[SESSION_COOKIE_NAME]
    ? hashToken(cookies[SESSION_COOKIE_NAME])
    : '';

  store.salt = newSalt;
  store.passwordHash = newHash;
  // Keep only the current active session; revoke other devices
  store.sessions = activeTokenHash
    ? store.sessions.filter(
        (s) => s.expiresAt > Date.now() && timingSafeHexEqual(s.tokenHash, activeTokenHash)
      )
    : [];
  saveStore(store);
  return { ok: true };
}

/**
 * Basic CSRF protection for cookie-authenticated mutating routes:
 * requires either X-Requested-With: rafiq OR matching Origin host.
 */
export function verifySameOriginOrHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'rafiq') return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const targetHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    return Boolean(targetHost) && originHost === targetHost;
  } catch {
    return false;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!verifySameOriginOrHeader(req)) {
    res.status(403).json({ error: 'طلب غير مسموح به.' });
    return;
  }
  const session = getSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
    return;
  }
  next();
}
