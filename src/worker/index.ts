// Pre-Vibrant: Bioventure Connect: one Worker serves the screens (./dist) and the API (/api/*).
import { Hono } from 'hono';
import type { Column, ColumnType, Role } from '../shared/types';
import {
  checkPasswordRules,
  createFirstAdmin,
  hashPassword,
  login,
  logout,
  requireSuper,
  requireUser,
  safeEqual,
  toUser,
  verifyPassword,
  type UserRow,
} from './auth';
import { callBridge } from './bridge';
import { getSettings, HttpError, markDirty, now, setSettings, type AppEnv, type Env } from './env';
import {
  cleanEdit,
  getSheet,
  getSheetRow,
  listSheets,
  newColumnId,
  nextPosition,
  saveColumnsStmt,
  stamp,
  touchSheetStmt,
  updateRows,
} from './sheets';
import { buildSummary } from './summary';
import { createProject, pullResponses, pushProject, scheduled, syncState } from './sync';

const app = new Hono<AppEnv>();

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'Something went wrong on the server. Try again.' }, 500);
});

async function body<T = Record<string, unknown>>(c: { req: { json: () => Promise<unknown> } }): Promise<T> {
  try {
    return ((await c.req.json()) ?? {}) as T;
  } catch {
    throw new HttpError(400, 'The request was not valid JSON.');
  }
}

const text = (v: unknown, field: string, max = 120) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) throw new HttpError(422, `${field} is required.`);
  if (s.length > max) throw new HttpError(422, `${field} is too long.`);
  return s;
};

const USERNAME = /^[a-z0-9._-]{3,32}$/i;

// ---- open routes -------------------------------------------------------------------------------

app.get('/api/health', (c) => c.json({ ok: true }));

app.get('/api/setup', async (c) => {
  const r = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM pv_users').first<{ n: number }>();
  return c.json({ needed: !r?.n });
});

app.post('/api/setup', async (c) => {
  if (c.req.header('x-pv') !== '1') throw new HttpError(403, 'Request refused.');
  const b = await body(c);
  if (!c.env.PASSWORD_PEPPER) throw new HttpError(500, 'The PASSWORD_PEPPER secret is not set on the Worker.');
  if (typeof b.key !== 'string' || !safeEqual(b.key.trim(), c.env.PASSWORD_PEPPER)) {
    throw new HttpError(403, 'That setup key is not right. It is the PASSWORD_PEPPER value from .env.local.');
  }
  const username = text(b.username, 'Username', 32).toLowerCase();
  if (!USERNAME.test(username)) throw new HttpError(422, 'Username: 3–32 letters, numbers, dots, dashes or underscores.');
  await createFirstAdmin(c, text(b.name, 'Name'), username, checkPasswordRules(b.password));
  return c.json({ ok: true });
});

app.post('/api/auth/login', async (c) => {
  if (c.req.header('x-pv') !== '1') throw new HttpError(403, 'Request refused.');
  const b = await body(c);
  if (typeof b.username !== 'string' || typeof b.password !== 'string' || !b.username || !b.password) {
    throw new HttpError(422, 'Enter your username and password.');
  }
  return c.json({ user: await login(c, b.username, b.password) });
});

app.post('/api/auth/logout', async (c) => {
  await logout(c);
  return c.json({ ok: true });
});

// ---- signed-in routes --------------------------------------------------------------------------

app.use('/api/*', requireUser);

app.get('/api/auth/me', (c) => c.json({ user: c.get('user') }));

app.post('/api/auth/password', async (c) => {
  const b = await body(c);
  const me = c.get('user');
  const row = await c.env.DB.prepare('SELECT * FROM pv_users WHERE id = ?').bind(me.id).first<UserRow>();
  if (!row || typeof b.current !== 'string' || !(await verifyPassword(c.env, b.current, row.password_hash))) {
    throw new HttpError(422, 'Your current password is not right.');
  }
  const hash = await hashPassword(c.env, checkPasswordRules(b.password));
  await c.env.DB.prepare('UPDATE pv_users SET password_hash = ?, must_change = 0 WHERE id = ?').bind(hash, me.id).run();
  return c.json({ ok: true });
});

// Users (super admin only)
app.get('/api/users', requireSuper, async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM pv_users ORDER BY role DESC, name').all<UserRow>();
  return c.json({ users: results.map(toUser) });
});

app.post('/api/users', requireSuper, async (c) => {
  const b = await body(c);
  const username = text(b.username, 'Username', 32).toLowerCase();
  if (!USERNAME.test(username)) throw new HttpError(422, 'Username: 3–32 letters, numbers, dots, dashes or underscores.');
  const role: Role = b.role === 'superadmin' ? 'superadmin' : 'admin';
  const hash = await hashPassword(c.env, checkPasswordRules(b.password));
  try {
    await c.env.DB.prepare(
      'INSERT INTO pv_users (username, name, role, password_hash, must_change, created_at) VALUES (?, ?, ?, ?, 1, ?)',
    )
      .bind(username, text(b.name, 'Name'), role, hash, now())
      .run();
  } catch {
    throw new HttpError(409, `The username "${username}" is taken.`);
  }
  return c.json({ ok: true });
});

app.patch('/api/users/:id', requireSuper, async (c) => {
  const id = Number(c.req.param('id'));
  const me = c.get('user');
  const b = await body(c);
  const db = c.env.DB;
  const stmts: D1PreparedStatement[] = [];
  if (b.name !== undefined) stmts.push(db.prepare('UPDATE pv_users SET name = ? WHERE id = ?').bind(text(b.name, 'Name'), id));
  if (b.role !== undefined) {
    if (id === me.id) throw new HttpError(422, 'You cannot change your own role.');
    stmts.push(db.prepare('UPDATE pv_users SET role = ? WHERE id = ?').bind(b.role === 'superadmin' ? 'superadmin' : 'admin', id));
  }
  if (b.active !== undefined) {
    if (id === me.id) throw new HttpError(422, 'You cannot switch off your own account.');
    stmts.push(db.prepare('UPDATE pv_users SET active = ? WHERE id = ?').bind(b.active ? 1 : 0, id));
    if (!b.active) stmts.push(db.prepare('DELETE FROM pv_sessions WHERE user_id = ?').bind(id));
  }
  if (b.password !== undefined) {
    const hash = await hashPassword(c.env, checkPasswordRules(b.password));
    stmts.push(
      db.prepare('UPDATE pv_users SET password_hash = ?, must_change = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?').bind(hash, id),
      db.prepare('DELETE FROM pv_sessions WHERE user_id = ?').bind(id),
    );
  }
  if (stmts.length) await db.batch(stmts);
  return c.json({ ok: true });
});

// Sheets
app.get('/api/sheets', async (c) => c.json({ sheets: await listSheets(c.env.DB) }));
app.get('/api/sheets/:id', async (c) => c.json(await getSheet(c.env.DB, c.req.param('id'))));

app.post('/api/sheets', async (c) => {
  const b = await body(c);
  const name = text(b.name, 'Tab name', 60);
  const db = c.env.DB;
  const id = `t${Date.now().toString(36)}`;
  const pos = await db.prepare('SELECT MAX(position) AS p FROM pv_sheets').first<{ p: number }>();
  const columns: Column[] = [1, 2, 3].map((i) => ({ id: `c${i}`, name: `Column ${i}`, type: 'text' }));
  await db.batch([
    db
      .prepare("INSERT INTO pv_sheets (id, name, kind, columns, position, updated_at) VALUES (?, ?, 'custom', ?, ?, ?)")
      .bind(id, name, JSON.stringify(columns), (pos?.p ?? 0) + 1, now()),
    markDirty(db),
  ]);
  return c.json({ id });
});

app.patch('/api/sheets/:id', async (c) => {
  const b = await body(c);
  const db = c.env.DB;
  await getSheetRow(db, c.req.param('id'));
  await db.batch([
    db.prepare('UPDATE pv_sheets SET name = ?, updated_at = ? WHERE id = ?').bind(text(b.name, 'Tab name', 60), now(), c.req.param('id')),
    markDirty(db),
  ]);
  return c.json({ ok: true });
});

app.delete('/api/sheets/:id', requireSuper, async (c) => {
  const s = await getSheetRow(c.env.DB, c.req.param('id'));
  if (s.kind !== 'custom') throw new HttpError(422, 'Built-in tabs cannot be deleted.');
  const db = c.env.DB;
  await db.batch([
    db.prepare('DELETE FROM pv_rows WHERE sheet_id = ?').bind(s.id),
    db.prepare('DELETE FROM pv_sheets WHERE id = ?').bind(s.id),
    markDirty(db),
  ]);
  return c.json({ ok: true });
});

const COLUMN_TYPES: ColumnType[] = ['text', 'choice'];
const cleanOptions = (v: unknown) =>
  Array.isArray(v) ? [...new Set(v.map((o) => String(o).trim()).filter(Boolean))].slice(0, 50) : undefined;

app.post('/api/sheets/:id/columns', async (c) => {
  const b = await body(c);
  const db = c.env.DB;
  const s = await getSheetRow(db, c.req.param('id'));
  const cols = [...s.columns];
  const type: ColumnType = COLUMN_TYPES.includes(b.type as ColumnType) ? (b.type as ColumnType) : 'text';
  const col: Column = { id: newColumnId(cols), name: text(b.name, 'Column name', 80), type };
  if (type === 'choice') col.options = cleanOptions(b.options) ?? [];
  const at = s.kind === 'registrations' ? cols.findIndex((x) => x.id === '_status') : -1;
  cols.splice(at < 0 ? cols.length : at, 0, col);
  await db.batch([saveColumnsStmt(db, s.id, cols), markDirty(db)]);
  return c.json({ id: col.id });
});

app.patch('/api/sheets/:id/columns/:col', async (c) => {
  const b = await body(c);
  const db = c.env.DB;
  const s = await getSheetRow(db, c.req.param('id'));
  const cols = [...s.columns];
  const i = cols.findIndex((x) => x.id === c.req.param('col'));
  if (i < 0) throw new HttpError(404, 'That column no longer exists.');
  const col = { ...cols[i]! };
  if (b.name !== undefined) col.name = text(b.name, 'Column name', 80);
  if (b.filter !== undefined) col.filter = !!b.filter;
  if (b.type !== undefined && !col.system && COLUMN_TYPES.includes(b.type as ColumnType)) col.type = b.type as ColumnType;
  if (b.options !== undefined && col.type === 'choice') col.options = cleanOptions(b.options) ?? [];
  cols[i] = col;
  if (b.move === -1 || b.move === 1) {
    const j = i + (b.move as number);
    if (j >= 0 && j < cols.length) [cols[i], cols[j]] = [cols[j]!, cols[i]!];
  }
  await db.batch([saveColumnsStmt(db, s.id, cols), markDirty(db)]);
  return c.json({ ok: true });
});

app.delete('/api/sheets/:id/columns/:col', async (c) => {
  const db = c.env.DB;
  const s = await getSheetRow(db, c.req.param('id'));
  const col = s.columns.find((x) => x.id === c.req.param('col'));
  if (!col) throw new HttpError(404, 'That column no longer exists.');
  if (col.system) throw new HttpError(422, `"${col.name}" is a built-in column and cannot be deleted.`);
  const stmts = [saveColumnsStmt(db, s.id, s.columns.filter((x) => x.id !== col.id)), markDirty(db)];
  if (col.source) {
    // A deleted form question stays deleted: the next sync must not bring it back.
    const ignored: string[] = JSON.parse((await getSettings(db)).ignored_questions || '[]');
    ignored.push(col.source.trim().replace(/\s+/g, ' ').toLowerCase());
    await setSettings(db, { ignored_questions: JSON.stringify([...new Set(ignored)]) });
  }
  await db.batch(stmts);
  return c.json({ ok: true });
});

app.post('/api/sheets/:id/rows', async (c) => {
  const b = await body(c);
  const db = c.env.DB;
  const me = c.get('user');
  const s = await getSheetRow(db, c.req.param('id'));
  const data = b.data ? cleanEdit(s.columns, b.data, me.name) : {};
  if (s.kind === 'registrations') {
    data._status ??= 'Pending';
    data._submitted = `${stamp()} (added by hand)`;
  }
  const t = now();
  const r = await db
    .prepare('INSERT INTO pv_rows (sheet_id, data, position, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(s.id, JSON.stringify(data), await nextPosition(db, s.id), t, t, me.name)
    .first<{ id: number }>();
  await db.batch([touchSheetStmt(db, s.id), markDirty(db)]);
  return c.json({ id: r!.id });
});

app.patch('/api/sheets/:id/rows/:row', async (c) => {
  const b = await body(c);
  const db = c.env.DB;
  const me = c.get('user');
  const s = await getSheetRow(db, c.req.param('id'));
  const patch = cleanEdit(s.columns, b.data, me.name);
  if (!Object.keys(patch).length) throw new HttpError(422, 'That cell cannot be edited.');
  await updateRows(db, s.id, [Number(c.req.param('row'))], patch, me.name);
  return c.json({ ok: true, patch });
});

app.post('/api/sheets/:id/rows/delete', async (c) => {
  const b = await body<{ ids?: unknown }>(c);
  const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger).slice(0, 1000) : [];
  if (!ids.length) throw new HttpError(422, 'Pick at least one row.');
  const db = c.env.DB;
  const sid = c.req.param('id');
  await db.batch([
    ...ids.map((id) => db.prepare('DELETE FROM pv_rows WHERE id = ? AND sheet_id = ?').bind(id, sid)),
    touchSheetStmt(db, sid),
    markDirty(db),
  ]);
  return c.json({ ok: true });
});

// Approvals
app.post('/api/registrations/decide', async (c) => {
  const b = await body(c);
  const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter(Number.isInteger).slice(0, 1000) : [];
  if (!ids.length) throw new HttpError(422, 'Pick at least one registration.');
  if (!['Approved', 'Declined', 'Pending'].includes(b.status as string)) throw new HttpError(422, 'Unknown decision.');
  const me = c.get('user');
  const s = await getSheetRow(c.env.DB, 'registrations');
  const patch = cleanEdit(s.columns, { _status: b.status, ...(typeof b.note === 'string' ? { _note: b.note } : {}) }, me.name);
  await updateRows(c.env.DB, 'registrations', ids, patch, me.name);
  return c.json({ ok: true });
});

app.get('/api/summary', async (c) => c.json(await buildSummary(c.env)));

// Google: settings and sync
app.get('/api/settings', async (c) => {
  const s = await getSettings(c.env.DB);
  return c.json({ formUrl: s.form_url ?? '', formTitle: s.form_title ?? '', projectUrl: s.project_url ?? '', sync: await syncState(c.env) });
});

const GOOGLE_DOC = /^https:\/\/docs\.google\.com\/(forms|spreadsheets)\/d\/(?!e\/)([\w-]{20,})/;

app.put('/api/settings/form', requireSuper, async (c) => {
  const b = await body(c);
  const url = typeof b.url === 'string' ? b.url.trim() : '';
  if (url && !GOOGLE_DOC.test(url)) {
    throw new HttpError(
      422,
      /forms\/d\/e\/|forms\.gle/.test(url)
        ? 'That is the link people fill in. Open the form for editing and copy the address bar instead (it contains /forms/d/…/edit).'
        : 'Paste the edit link of a Google Form, or of its response sheet.',
    );
  }
  await setSettings(c.env.DB, { form_url: url || null, last_pull_error: null });
  return c.json({ ok: true });
});

app.put('/api/settings/project', requireSuper, async (c) => {
  const b = await body(c);
  const url = typeof b.url === 'string' ? b.url.trim() : '';
  const m = GOOGLE_DOC.exec(url);
  if (url && (!m || m[1] !== 'spreadsheets')) throw new HttpError(422, 'Paste the link of a Google Sheet.');
  await setSettings(c.env.DB, {
    project_id: m ? m[2]! : null,
    project_url: m ? url.split('#')[0]! : null,
    project_dirty: '1',
    last_push_error: null,
  });
  if (m) await pushProject(c.env);
  return c.json({ ok: true });
});

app.post('/api/sync/test', requireSuper, async (c) => c.json(await callBridge(c.env, 'ping')));
app.post('/api/sync/create-project', requireSuper, async (c) => c.json(await createProject(c.env)));
app.post('/api/sync/pull', async (c) => c.json(await pullResponses(c.env)));
app.post('/api/sync/push', async (c) => c.json(await pushProject(c.env)));
app.post('/api/sync/now', async (c) => {
  const s = await getSettings(c.env.DB);
  const pulled = s.form_url ? await pullResponses(c.env) : null;
  const pushed = s.project_id ? await pushProject(c.env) : null;
  return c.json({ pulled, pushed });
});

app.all('/api/*', () => {
  throw new HttpError(404, 'Not found.');
});

export default {
  fetch: app.fetch,
  async scheduled(_e: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(scheduled(env));
  },
} satisfies ExportedHandler<Env>;
