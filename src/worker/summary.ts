import { identityColumns, normStatus, splitAnswer, STATUSES, type Status, type Summary } from '../shared/types';
import type { Env } from './env';
import { getRows, getSheetRow, stamp } from './sheets';
import { syncState } from './sync';

export async function buildSummary(env: Env): Promise<Summary> {
  const db = env.DB;
  const reg = await getSheetRow(db, 'registrations');
  const rows = await getRows(db, 'registrations');
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
  for (const r of rows) byStatus[normStatus(r.data._status)]++;

  const today = stamp().slice(0, 10);
  const days: string[] = [];
  for (let i = 13; i >= 0; i--) days.push(stamp(Date.now() - i * 86_400_000).slice(0, 10));
  const perDayMap = new Map(days.map((d) => [d, 0]));
  for (const r of rows) {
    const d = (r.data._submitted ?? '').slice(0, 10);
    if (perDayMap.has(d)) perDayMap.set(d, perDayMap.get(d)! + 1);
  }

  const breakdowns = reg.columns
    .filter((c) => c.filter)
    .slice(0, 4)
    .map((c) => {
      const counts = new Map<string, number>();
      for (const r of rows) for (const v of splitAnswer(r.data[c.id])) counts.set(v, (counts.get(v) ?? 0) + 1);
      return {
        column: c.id,
        name: c.name,
        values: [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count).slice(0, 6),
      };
    });

  const id = identityColumns(reg.columns);
  const recent = [...rows]
    .sort((a, b) => (b.data._submitted ?? '').localeCompare(a.data._submitted ?? ''))
    .slice(0, 6)
    .map((r) => ({
      id: r.id,
      name: (id.name && r.data[id.name]) || (id.email && r.data[id.email]) || `Row ${r.id}`,
      org: (id.org && r.data[id.org]) || '',
      status: normStatus(r.data._status),
      submitted: r.data._submitted ?? '',
    }));

  const committees = (await getRows(db, 'committees')).filter((r) => (r.data.name ?? '').trim());
  const members = (await getRows(db, 'members')).filter((r) => (r.data.name ?? '').trim());
  const withLead = new Set(members.filter((m) => /lead/i.test(m.data.role ?? '')).map((m) => (m.data.committee ?? '').trim()));
  const withoutLead = committees.filter((c) => !(c.data.lead ?? '').trim() && !withLead.has(c.data.name!.trim())).length;

  return {
    total: rows.length,
    byStatus,
    today: perDayMap.get(today) ?? 0,
    perDay: days.map((day) => ({ day, count: perDayMap.get(day) ?? 0 })),
    breakdowns,
    recent,
    committees: { count: committees.length, members: members.length, withoutLead },
    sync: await syncState(env),
  };
}
