import type { User } from '../shared/types';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Secret. Mixed into every password hash; never change it once users exist. Also the first-run setup key. */
  PASSWORD_PEPPER?: string;
  /** Secret. The Apps Script web-app URL ending in /exec ("mock" in local development). */
  BRIDGE_URL?: string;
  /** Secret. Same value as the Apps Script Script Property BRIDGE_SECRET. */
  BRIDGE_SECRET?: string;
  ENVIRONMENT?: string;
  SESSION_IDLE_HOURS?: string;
  SESSION_MAX_DAYS?: string;
  PASSWORD_ITERATIONS?: string;
}

export type AppEnv = { Bindings: Env; Variables: { user: User } };

export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 502 | 503,
    message: string,
  ) {
    super(message);
  }
}

export const now = () => Date.now();

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const r = await db.prepare('SELECT value FROM pv_settings WHERE key = ?').bind(key).first<{ value: string }>();
  return r?.value ?? null;
}

export async function getSettings(db: D1Database): Promise<Record<string, string>> {
  const { results } = await db.prepare('SELECT key, value FROM pv_settings').all<{ key: string; value: string }>();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

export function setSettingStmt(db: D1Database, key: string, value: string | null) {
  return value === null
    ? db.prepare('DELETE FROM pv_settings WHERE key = ?').bind(key)
    : db
        .prepare('INSERT INTO pv_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .bind(key, value);
}

export async function setSettings(db: D1Database, values: Record<string, string | null>) {
  await db.batch(Object.entries(values).map(([k, v]) => setSettingStmt(db, k, v)));
}

/** Any change to sheet data: the Google project sheet copy is now out of date. */
export const markDirty = (db: D1Database) => setSettingStmt(db, 'project_dirty', '1');
