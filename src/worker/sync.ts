// Form responses → Registrations tab (only new responses are added; edits made in the app are never
// overwritten). All tabs → the Google project sheet (a full copy, rewritten each time).
import { CONCLAVE_NAME, type Column, type SyncState } from '../shared/types';
import { bridgeMode, callBridge, type FormData, type Tab } from './bridge';
import { getSettings, HttpError, markDirty, now, setSettings, type Env } from './env';
import { getRows, getSheetRow, listSheets, newColumnId, saveColumnsStmt, stamp, touchSheetStmt } from './sheets';

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** Choice-like answers: few distinct values, all short. Used when a plain response sheet gives no question types. */
function looksLikeChoice(values: string[]) {
  const filled = values.filter(Boolean);
  if (filled.length < 3) return false;
  const distinct = new Set(filled.flatMap((v) => v.split(/,\s+/)));
  return distinct.size <= 12 && [...distinct].every((v) => v.length <= 60);
}

export async function pullResponses(env: Env): Promise<{ added: number; total: number; title: string }> {
  const db = env.DB;
  const settings = await getSettings(db);
  const url = settings.form_url;
  if (!url) throw new HttpError(409, 'No Google Form is linked yet. Add its link in Settings.');
  let form: FormData;
  try {
    form = await callBridge<FormData>(env, 'readResponses', { url });
  } catch (e) {
    await setSettings(db, { last_pull_error: (e as Error).message, last_pull_try: String(now()) });
    throw e;
  }

  const sheet = await getSheetRow(db, 'registrations');
  const columns: Column[] = [...sheet.columns];
  const ignored = new Set<string>(JSON.parse(settings.ignored_questions || '[]'));
  const colFor = new Map<string, string>(); // question title → column id
  let changedColumns = false;

  for (const q of form.questions) {
    if (ignored.has(norm(q.title))) continue;
    let col = columns.find((c) => norm(c.source ?? c.name) === norm(q.title));
    if (!col) {
      const choice = q.choice ?? looksLikeChoice(form.responses.map((r) => r.answers[q.title] ?? ''));
      col = { id: newColumnId(columns, 'q'), name: q.title, type: 'text', source: q.title, ...(choice ? { filter: true } : {}) };
      const at = columns.findIndex((c) => c.id === '_status');
      columns.splice(at < 0 ? columns.length : at, 0, col);
      changedColumns = true;
    }
    colFor.set(q.title, col.id);
  }

  const existing = new Set((await getRows(db, 'registrations')).map((r) => r.sourceKey).filter(Boolean));
  const fresh = form.responses.filter((r) => r.key && !existing.has(r.key));
  const r = await db.prepare("SELECT MAX(position) AS p FROM pv_rows WHERE sheet_id = 'registrations'").first<{ p: number | null }>();
  let pos = (r?.p ?? 0) + 1;
  const t = now();
  const inserts = fresh.map((resp) => {
    const data: Record<string, string> = { _submitted: stamp(resp.submitted), _status: 'Pending' };
    for (const [title, id] of colFor) data[id] = (resp.answers[title] ?? '').slice(0, 5000);
    return db
      .prepare(
        `INSERT OR IGNORE INTO pv_rows (sheet_id, data, source_key, position, created_at, updated_at, updated_by)
         VALUES ('registrations', ?, ?, ?, ?, ?, 'Google Form')`,
      )
      .bind(JSON.stringify(data), resp.key, pos++, t, t);
  });

  const meta = [
    ...(changedColumns ? [saveColumnsStmt(db, 'registrations', columns)] : []),
    ...(fresh.length ? [touchSheetStmt(db, 'registrations'), markDirty(db)] : changedColumns ? [markDirty(db)] : []),
  ];
  for (let i = 0; i < inserts.length; i += 80) await db.batch(inserts.slice(i, i + 80));
  if (meta.length) await db.batch(meta);
  await setSettings(db, { last_pull: String(now()), last_pull_error: null, form_title: form.title });
  return { added: fresh.length, total: form.responses.length, title: form.title };
}

export async function pushProject(env: Env): Promise<{ tabs: number; url: string }> {
  const db = env.DB;
  const settings = await getSettings(db);
  const id = settings.project_id;
  if (!id) throw new HttpError(409, 'No Google project sheet is linked yet. Create or link one in Settings.');
  await setSettings(db, { project_dirty: '0' }); // edits made during the copy set it back to 1
  try {
    const tabs: Tab[] = [];
    for (const meta of await listSheets(db)) {
      const sheet = await getSheetRow(db, meta.id);
      const rows = await getRows(db, meta.id);
      tabs.push({
        name: meta.name,
        headers: sheet.columns.map((c) => c.name),
        rows: rows.map((row) => sheet.columns.map((c) => row.data[c.id] ?? '')),
      });
    }
    const out = await callBridge<{ tabs: number; url: string }>(env, 'writeProject', { id, tabs });
    await setSettings(db, { last_push: String(now()), last_push_error: null });
    return out;
  } catch (e) {
    await setSettings(db, { project_dirty: '1', last_push_error: (e as Error).message });
    throw e;
  }
}

export async function createProject(env: Env) {
  const out = await callBridge<{ id: string; url: string }>(env, 'createProject', { title: `${CONCLAVE_NAME} · Project sheet` });
  await setSettings(env.DB, { project_id: out.id, project_url: out.url, project_dirty: '1' });
  await pushProject(env);
  return out;
}

export async function syncState(env: Env): Promise<SyncState> {
  const s = await getSettings(env.DB);
  const num = (k: string) => (s[k] ? Number(s[k]) : null);
  return {
    formLinked: !!s.form_url,
    projectLinked: !!s.project_id,
    projectUrl: s.project_url ?? null,
    lastPull: num('last_pull'),
    lastPullError: s.last_pull_error ?? null,
    lastPush: num('last_push'),
    lastPushError: s.last_push_error ?? null,
    pending: s.project_dirty === '1',
    bridge: bridgeMode(env),
  };
}

/** The 5-minute job: fetch new form responses, then refresh the Google copy if anything changed. */
export async function scheduled(env: Env) {
  const s = await getSettings(env.DB);
  if (bridgeMode(env) === 'missing') return;
  if (s.form_url) await pullResponses(env).catch(() => undefined);
  const after = await getSettings(env.DB);
  if (after.project_id && after.project_dirty === '1') await pushProject(env).catch(() => undefined);
}
