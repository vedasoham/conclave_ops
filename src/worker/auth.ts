// Local username + password login (no Google / OAuth). Passwords: PBKDF2-SHA256 over an HMAC of the
// password with the PASSWORD_PEPPER secret. Sessions: a random token in an HttpOnly cookie; only its
// SHA-256 hash is stored.
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Role, User } from '../shared/types';
import { HttpError, now, type AppEnv, type Env } from './env';

const enc = new TextEncoder();
const COOKIE = 'pv_session';
const MAX_FAILS = 5;
const LOCK_MS = 10 * 60_000;

const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function hmac(key: string, msg: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(msg));
}

async function sha256(s: string) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

/** Compares two strings in time that does not depend on where they differ. */
export function safeEqual(a: string, b: string) {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function derive(env: Env, password: string, salt: Uint8Array, iterations: number) {
  if (!env.PASSWORD_PEPPER) throw new HttpError(500, 'The PASSWORD_PEPPER secret is not set on the Worker.');
  const peppered = await hmac(env.PASSWORD_PEPPER, password);
  const key = await crypto.subtle.importKey('raw', peppered, 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

export async function hashPassword(env: Env, password: string) {
  const iterations = Math.min(Number(env.PASSWORD_ITERATIONS) || 10_000, 100_000);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pv1$${iterations}$${b64(salt)}$${b64(await derive(env, password, salt, iterations))}`;
}

export async function verifyPassword(env: Env, password: string, stored: string) {
  const [tag, iter, salt, hash] = stored.split('$');
  if (tag !== 'pv1' || !iter || !salt || !hash) return false;
  return safeEqual(b64(await derive(env, password, unb64(salt), Number(iter))), hash);
}

export function checkPasswordRules(pw: unknown): string {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(422, 'Use at least 8 characters for the password.');
  if (pw.length > 200) throw new HttpError(422, 'That password is too long.');
  return pw;
}

interface UserRow {
  id: number;
  username: string;
  name: string;
  role: Role;
  password_hash: string;
  active: number;
  must_change: number;
  failed_attempts: number;
  locked_until: number | null;
  last_login: number | null;
}

export const toUser = (r: UserRow): User => ({
  id: r.id,
  username: r.username,
  name: r.name,
  role: r.role,
  active: !!r.active,
  mustChange: !!r.must_change,
  lastLogin: r.last_login,
});

async function startSession(c: Context<AppEnv>, userId: number) {
  const token = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (m) => ({ '+': '-', '/': '_', '=': '' })[m]!);
  const t = now();
  await c.env.DB.prepare('INSERT INTO pv_sessions (token_hash, user_id, created_at, last_seen) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, t, t)
    .run();
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: (Number(c.env.SESSION_MAX_DAYS) || 7) * 86_400,
  });
}

export async function login(c: Context<AppEnv>, username: string, password: string): Promise<User> {
  const db = c.env.DB;
  const row = await db.prepare('SELECT * FROM pv_users WHERE username = ?').bind(username.trim()).first<UserRow>();
  const t = now();
  if (row?.locked_until && row.locked_until > t) {
    const mins = Math.ceil((row.locked_until - t) / 60_000);
    throw new HttpError(429, `Too many wrong passwords. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
  }
  const ok = row ? await verifyPassword(c.env, password, row.password_hash) : (await hashPassword(c.env, password), false);
  if (!row || !ok) {
    if (row) {
      const fails = row.failed_attempts + 1;
      await db
        .prepare('UPDATE pv_users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
        .bind(fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? t + LOCK_MS : null, row.id)
        .run();
    }
    throw new HttpError(401, 'Wrong username or password.');
  }
  if (!row.active) throw new HttpError(403, 'This account is switched off. Ask the super admin.');
  await db.prepare('UPDATE pv_users SET failed_attempts = 0, locked_until = NULL, last_login = ? WHERE id = ?').bind(t, row.id).run();
  await startSession(c, row.id);
  return toUser({ ...row, last_login: t });
}

export async function logout(c: Context<AppEnv>) {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare('DELETE FROM pv_sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  deleteCookie(c, COOKIE, { path: '/', secure: true });
}

export async function createFirstAdmin(c: Context<AppEnv>, name: string, username: string, password: string) {
  const db = c.env.DB;
  const hash = await hashPassword(c.env, password);
  const r = await db
    .prepare(
      `INSERT INTO pv_users (username, name, role, password_hash, created_at)
       SELECT ?, ?, 'superadmin', ?, ? WHERE NOT EXISTS (SELECT 1 FROM pv_users)`,
    )
    .bind(username, name, hash, now())
    .run();
  if (!r.meta.changes) throw new HttpError(409, 'The super admin already exists. Sign in instead.');
  const row = await db.prepare('SELECT id FROM pv_users WHERE username = ?').bind(username).first<{ id: number }>();
  await startSession(c, row!.id);
}

/** Loads the signed-in user for every /api route except the open ones; rejects cross-site writes. */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('x-pv') !== '1') throw new HttpError(403, 'Request refused.');
  const token = getCookie(c, COOKIE);
  if (!token) throw new HttpError(401, 'Please sign in.');
  const hash = await sha256(token);
  const row = await c.env.DB.prepare(
    `SELECT u.*, s.created_at AS s_created, s.last_seen AS s_seen FROM pv_sessions s
     JOIN pv_users u ON u.id = s.user_id WHERE s.token_hash = ?`,
  )
    .bind(hash)
    .first<UserRow & { s_created: number; s_seen: number }>();
  const t = now();
  const idle = (Number(c.env.SESSION_IDLE_HOURS) || 12) * 3_600_000;
  const max = (Number(c.env.SESSION_MAX_DAYS) || 7) * 86_400_000;
  if (!row || !row.active || t - row.s_seen > idle || t - row.s_created > max) {
    if (row) await c.env.DB.prepare('DELETE FROM pv_sessions WHERE token_hash = ?').bind(hash).run();
    deleteCookie(c, COOKIE, { path: '/', secure: true });
    throw new HttpError(401, 'Your session ended. Please sign in again.');
  }
  if (t - row.s_seen > 5 * 60_000) {
    await c.env.DB.prepare('UPDATE pv_sessions SET last_seen = ? WHERE token_hash = ?').bind(t, hash).run();
  }
  c.set('user', toUser(row));
  await next();
};

export const requireSuper: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get('user').role !== 'superadmin') throw new HttpError(403, 'Only the super admin can do this.');
  await next();
};

export type { UserRow };
