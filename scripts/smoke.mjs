// End-to-end API check against a fresh local run (npm run dev, sample form). Usage: node scripts/smoke.mjs [baseUrl]
import { readFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:8787';
const pepper = /PASSWORD_PEPPER=(.*)/.exec(readFileSync('.dev.vars', 'utf8'))[1].trim();
let failures = 0;
const ok = (cond, label) => {
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}`);
  if (!cond) failures++;
};

function client() {
  let cookie = '';
  return async (path, { method, body, csrf = true } = {}) => {
    const res = await fetch(BASE + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { 'content-type': 'application/json', ...(csrf ? { 'x-pv': '1' } : {}), ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
}

const su = client();
const anon = client();

console.log('Setup and sign-in');
ok((await anon('/api/auth/me')).status === 401, 'signed-out /me is 401');
let r = await su('/api/setup');
const fresh = r.body.needed === true;
if (fresh) {
  ok((await su('/api/setup', { body: { key: 'wrong', name: 'X', username: 'admin', password: 'longenough1' } })).status === 403, 'wrong setup key refused');
  r = await su('/api/setup', { body: { key: pepper, name: 'Test Super', username: 'admin', password: 'SuperPass123' } });
  ok(r.status === 200, 'super admin created with the setup key');
  ok((await anon('/api/setup', { body: { key: pepper, name: 'Y', username: 'other', password: 'longenough1' } })).status === 409, 'second setup refused');
} else {
  r = await su('/api/auth/login', { body: { username: 'admin', password: 'SuperPass123' } });
  ok(r.status === 200, 'super admin signs in');
}
ok((await su('/api/auth/me')).body.user?.role === 'superadmin', '/me says superadmin');
ok((await anon('/api/auth/login', { body: { username: 'admin', password: 'nope' } })).status === 401, 'wrong password is 401');
ok((await su('/api/sheets', { method: 'POST', body: { name: 'x' }, csrf: false })).status === 403, 'write without the x-pv header refused');

console.log('Google Form link and fetch (mock bridge)');
ok((await su('/api/settings/form', { method: 'PUT', body: { url: 'https://forms.gle/abc' } })).status === 422, 'short form link refused with help');
ok((await su('/api/settings/form', { method: 'PUT', body: { url: 'https://docs.google.com/forms/d/1abcdefghijklmnopqrstuvwxyz/edit' } })).status === 200, 'form edit link saved');
r = await su('/api/sync/pull', { method: 'POST' });
ok(r.status === 200 && r.body.added > 0, `first fetch added ${r.body.added} responses`);
const firstAdded = r.body.added;
r = await su('/api/sync/pull', { method: 'POST' });
ok(r.status === 200 && r.body.added === 2, `second fetch adds only the 2 new ones (got ${r.body.added})`);
let reg = (await su('/api/sheets/registrations')).body;
ok(reg.rows.length === firstAdded + 2, `Registrations tab has ${reg.rows.length} rows, no duplicates`);
const filterCols = reg.columns.filter((c) => c.filter).map((c) => c.name);
ok(filterCols.length === 4, `choice questions became filters: ${filterCols.join(' | ')}`);
ok(reg.columns.at(-3).id === '_status', 'form columns sit before Status');
ok(reg.rows.every((x) => x.data._status === 'Pending'), 'every new response is Pending');

console.log('Approvals');
const [a, b, c] = reg.rows.map((x) => x.id);
ok((await su('/api/registrations/decide', { body: { ids: [a, b], status: 'Approved', note: 'Good fit' } })).status === 200, 'approve two at once');
ok((await su('/api/registrations/decide', { body: { ids: [c], status: 'Declined' } })).status === 200, 'decline one');
reg = (await su('/api/sheets/registrations')).body;
const rowA = reg.rows.find((x) => x.id === a);
ok(rowA.data._status === 'Approved' && rowA.data._note === 'Good fit' && rowA.data._reviewed_by === 'Test Super', 'decision, note and reviewer stored');
let sum = (await su('/api/summary')).body;
ok(sum.byStatus.Approved === 2 && sum.byStatus.Declined === 1, 'summary counts the decisions');
ok(sum.breakdowns.length > 0 && sum.recent.length > 0, 'summary has breakdowns and recent list');

console.log('Sheets editing reflects everywhere');
ok((await su(`/api/sheets/registrations/rows/${c}`, { method: 'PATCH', body: { data: { _status: 'approved' } } })).status === 200, 'status typed in a cell');
sum = (await su('/api/summary')).body;
ok(sum.byStatus.Approved === 3 && sum.byStatus.Declined === 0, 'dashboard follows the cell edit');
r = await su(`/api/sheets/registrations/rows/${c}`, { method: 'PATCH', body: { data: { _submitted: 'hack' } } });
ok(r.status === 422, 'read-only column cannot be edited');
r = await su('/api/sheets/registrations/columns', { body: { name: 'Shortlist round', type: 'choice', options: ['R1', 'R2'] } });
ok(r.status === 200, 'column added to Registrations');
const colId = r.body.id;
ok((await su(`/api/sheets/registrations/columns/${colId}`, { method: 'PATCH', body: { name: 'Round' } })).status === 200, 'column renamed');
const q1 = reg.columns.find((x) => x.source === 'Experience in the field');
ok((await su(`/api/sheets/registrations/columns/${q1.id}`, { method: 'DELETE' })).status === 200, 'form-question column deleted');
await su('/api/sync/pull', { method: 'POST' });
reg = (await su('/api/sheets/registrations')).body;
ok(!reg.columns.some((x) => x.source === 'Experience in the field'), 'deleted form column does not come back on sync');
ok((await su('/api/sheets/registrations/columns/_status', { method: 'DELETE' })).status === 422, 'built-in column cannot be deleted');

console.log('Committees and members');
const comm = (await su('/api/sheets/committees')).body;
ok(comm.rows.length === 12, '12 starter committees');
r = await su('/api/sheets/members/rows', { body: { data: { name: 'Test Member', committee: 'Meals & Refreshments', role: 'Lead' } } });
ok(r.status === 200, 'member added');
const mem = (await su('/api/sheets/members')).body;
ok(mem.columns.find((x) => x.id === 'committee').options.includes('Stage Management'), 'Committee column offers committee names');
sum = (await su('/api/summary')).body;
ok(sum.committees.members === 1 && sum.committees.withoutLead === 11, 'committee summary counts members and leads');

console.log('Tabs');
r = await su('/api/sheets', { body: { name: 'Budget' } });
ok(r.status === 200, 'custom tab created');
const tab = r.body.id;
ok((await su(`/api/sheets/${tab}`, { method: 'PATCH', body: { name: 'Budget 2027' } })).status === 200, 'tab renamed');
r = await su(`/api/sheets/${tab}/rows`, { body: { data: { c1: 'Stage', c2: '50000' } } });
ok(r.status === 200, 'row added to custom tab');
ok((await su(`/api/sheets/${tab}/rows/delete`, { body: { ids: [r.body.id] } })).status === 200, 'row deleted');
ok((await su('/api/sheets/committees', { method: 'DELETE' })).status === 422, 'built-in tab cannot be deleted');

console.log('Google project sheet (mock)');
ok((await su('/api/sync/create-project', { method: 'POST' })).status === 200, 'project sheet created and filled');
let st = (await su('/api/settings')).body.sync;
ok(st.projectLinked && !st.pending && st.lastPush, 'copy is up to date');
await su(`/api/sheets/${tab}/rows`, { body: {} });
st = (await su('/api/settings')).body.sync;
ok(st.pending, 'an edit marks the copy out of date');
ok((await su('/api/sync/now', { method: 'POST' })).status === 200, 'Sync now: fetch + update');

console.log('Accounts');
const pw = 'TempPass9x';
ok((await su('/api/users', { body: { name: 'Dr Authority', username: 'authority1', password: pw } })).status === 200 || !fresh, 'admin created');
ok((await su('/api/users', { body: { name: 'Dup', username: 'authority1', password: pw } })).status === 409, 'duplicate username refused');
const adm = client();
r = await adm('/api/auth/login', { body: { username: 'authority1', password: pw } });
ok(r.status === 200 && r.body.user.mustChange, 'admin signs in and must change password');
ok((await adm('/api/users')).status === 403, 'admin cannot see accounts');
ok((await adm('/api/settings/form', { method: 'PUT', body: { url: '' } })).status === 403, 'admin cannot change settings');
ok((await adm(`/api/sheets/${tab}`, { method: 'DELETE' })).status === 403, 'admin cannot delete tabs');
ok((await adm('/api/registrations/decide', { body: { ids: [a], status: 'Pending' } })).status === 200, 'admin can decide');
ok((await adm('/api/auth/password', { body: { current: 'bad', password: 'NewPass123' } })).status === 422, 'wrong current password refused');
ok((await adm('/api/auth/password', { body: { current: pw, password: 'NewPass123' } })).status === 200, 'admin changes password');
const users = (await su('/api/users')).body.users;
const authority = users.find((u) => u.username === 'authority1');
ok((await su(`/api/users/${authority.id}`, { method: 'PATCH', body: { active: false } })).status === 200, 'super admin switches admin off');
ok((await adm('/api/auth/me')).status === 401, 'switched-off admin is signed out at once');
ok((await su(`/api/users/${users.find((u) => u.role === 'superadmin').id}`, { method: 'PATCH', body: { active: false } })).status === 422, 'cannot switch yourself off');
await su(`/api/users/${authority.id}`, { method: 'PATCH', body: { active: true, password: pw } });

console.log('Lockout');
const bad = client();
for (let i = 0; i < 5; i++) await bad('/api/auth/login', { body: { username: 'authority1', password: 'wrong' } });
ok((await bad('/api/auth/login', { body: { username: 'authority1', password: pw } })).status === 429, 'five wrong passwords lock the account for 10 minutes');

console.log('Sign out');
ok((await su('/api/auth/logout', { method: 'POST' })).status === 200, 'sign out');
ok((await su('/api/auth/me')).status === 401, 'session gone after sign out');

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
