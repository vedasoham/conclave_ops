// The tabs of the Sheets page and their rows. Every screen (Dashboard, Approvals, Committees) reads
// from here, so an edit on the Sheets page shows everywhere.
import type { Column, Row, SheetFull, SheetKind, SheetMeta } from '../shared/types';
import { HttpError, markDirty, now } from './env';

interface SheetRow {
  id: string;
  name: string;
  kind: SheetKind;
  columns: string;
  position: number;
  updated_at: number;
}
interface DataRow {
  id: number;
  data: string;
  source_key: string | null;
  position: number;
  updated_at: number;
  updated_by: string | null;
}

export const MAX_CELL = 5000;

export async function listSheets(db: D1Database): Promise<SheetMeta[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.name, s.kind, s.updated_at, (SELECT COUNT(*) FROM pv_rows r WHERE r.sheet_id = s.id) AS n
       FROM pv_sheets s ORDER BY s.position`,
    )
    .all<SheetRow & { n: number }>();
  return results.map((s) => ({ id: s.id, name: s.name, kind: s.kind, rowCount: s.n, updatedAt: s.updated_at }));
}

export async function getSheetRow(db: D1Database, id: string) {
  const s = await db.prepare('SELECT * FROM pv_sheets WHERE id = ?').bind(id).first<SheetRow>();
  if (!s) throw new HttpError(404, 'That tab no longer exists.');
  return { ...s, columns: JSON.parse(s.columns) as Column[] };
}

export async function getRows(db: D1Database, sheetId: string): Promise<(Row & { sourceKey: string | null })[]> {
  const { results } = await db
    .prepare('SELECT id, data, source_key, position, updated_at, updated_by FROM pv_rows WHERE sheet_id = ? ORDER BY position, id')
    .bind(sheetId)
    .all<DataRow>();
  return results.map((r) => ({
    id: r.id,
    data: JSON.parse(r.data),
    sourceKey: r.source_key,
    updatedAt: r.updated_at,
    updatedBy: r.updated_by,
  }));
}

export async function committeeNames(db: D1Database) {
  const rows = await getRows(db, 'committees');
  return rows.map((r) => (r.data.name ?? '').trim()).filter(Boolean);
}

export async function getSheet(db: D1Database, id: string): Promise<SheetFull> {
  const s = await getSheetRow(db, id);
  const rows = await getRows(db, id);
  let columns = s.columns;
  if (columns.some((c) => c.type === 'committee')) {
    const names = await committeeNames(db);
    columns = columns.map((c) => (c.type === 'committee' ? { ...c, options: names } : c));
  }
  return {
    id: s.id,
    name: s.name,
    kind: s.kind,
    updatedAt: s.updated_at,
    rowCount: rows.length,
    columns,
    rows: rows.map(({ sourceKey: _s, ...r }) => r),
  };
}

export function saveColumnsStmt(db: D1Database, id: string, columns: Column[]) {
  return db.prepare('UPDATE pv_sheets SET columns = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(columns), now(), id);
}

export const touchSheetStmt = (db: D1Database, id: string) =>
  db.prepare('UPDATE pv_sheets SET updated_at = ? WHERE id = ?').bind(now(), id);

/** "2026-12-23 14:05" in India time: readable in the grid and still sorts correctly. */
export function stamp(ms: number | string | Date = Date.now()) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(ms);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export function newColumnId(columns: Column[], prefix = 'c') {
  let i = columns.length + 1;
  while (columns.some((c) => c.id === `${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

/** Keeps only known, editable columns; trims and caps every value. Status edits record the reviewer. */
export function cleanEdit(columns: Column[], patch: unknown, by: string, allowReadonly = false): Record<string, string> {
  if (!patch || typeof patch !== 'object') throw new HttpError(422, 'Nothing to save.');
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    const col = columns.find((c) => c.id === k);
    if (!col || (col.type === 'readonly' && !allowReadonly)) continue;
    const s = v == null ? '' : String(v).slice(0, MAX_CELL);
    out[k] = col.type === 'status' ? normalStatus(s) : s;
  }
  if ('_status' in out) {
    out._reviewed_by = out._status === 'Pending' ? '' : by;
    out._reviewed_at = out._status === 'Pending' ? '' : stamp();
  }
  return out;
}

function normalStatus(s: string) {
  const v = s.trim().toLowerCase();
  if (v.startsWith('approv')) return 'Approved';
  if (v.startsWith('declin') || v.startsWith('reject')) return 'Declined';
  return 'Pending';
}

export async function nextPosition(db: D1Database, sheetId: string) {
  const r = await db.prepare('SELECT MAX(position) AS p FROM pv_rows WHERE sheet_id = ?').bind(sheetId).first<{ p: number | null }>();
  return (r?.p ?? 0) + 1;
}

export async function updateRows(db: D1Database, sheetId: string, ids: number[], patch: Record<string, string>, by: string) {
  if (!ids.length) return;
  const t = now();
  const stmts = ids.map((id) =>
    db
      .prepare(
        `UPDATE pv_rows SET data = json_patch(data, ?), updated_at = ?, updated_by = ? WHERE id = ? AND sheet_id = ?`,
      )
      .bind(JSON.stringify(patch), t, by, id, sheetId),
  );
  await db.batch([...stmts, touchSheetStmt(db, sheetId), markDirty(db)]);
}
