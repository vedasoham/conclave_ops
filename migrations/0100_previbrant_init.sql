-- Pre-Vibrant: Bioventure Connect. Fresh tables, prefixed pv_ so they never collide with the
-- tables an earlier app left in this database.

CREATE TABLE pv_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin', 'admin')),
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  must_change INTEGER NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  last_login INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE pv_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES pv_users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX pv_sessions_user ON pv_sessions(user_id);

CREATE TABLE pv_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- One row per tab of the Sheets page. columns = JSON array of {id, name, type, options?, system?, filter?}.
CREATE TABLE pv_sheets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('registrations', 'committees', 'members', 'custom')),
  columns TEXT NOT NULL,
  position INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- One row per sheet row. data = JSON object keyed by column id. source_key = the form response id.
CREATE TABLE pv_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sheet_id TEXT NOT NULL REFERENCES pv_sheets(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  source_key TEXT,
  position REAL NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);
CREATE INDEX pv_rows_sheet ON pv_rows(sheet_id, position);
CREATE UNIQUE INDEX pv_rows_source ON pv_rows(sheet_id, source_key) WHERE source_key IS NOT NULL;

INSERT INTO pv_sheets (id, name, kind, columns, position, updated_at) VALUES
('registrations', 'Registrations', 'registrations',
 '[{"id":"_submitted","name":"Submitted","type":"readonly","system":true},{"id":"_status","name":"Status","type":"status","system":true},{"id":"_note","name":"Review note","type":"text","system":true},{"id":"_reviewed_by","name":"Reviewed by","type":"readonly","system":true}]',
 1, CAST(strftime('%s','now') AS INTEGER) * 1000),
('committees', 'Committees', 'committees',
 '[{"id":"name","name":"Committee","type":"text","system":true},{"id":"desc","name":"Description","type":"text"},{"id":"lead","name":"Lead","type":"text"},{"id":"contact","name":"Lead contact","type":"text"}]',
 2, CAST(strftime('%s','now') AS INTEGER) * 1000),
('members', 'Committee members', 'members',
 '[{"id":"name","name":"Name","type":"text","system":true},{"id":"committee","name":"Committee","type":"committee","system":true},{"id":"role","name":"Role","type":"choice","options":["Lead","Member","Volunteer"]},{"id":"phone","name":"Phone","type":"text"},{"id":"email","name":"Email","type":"text"}]',
 3, CAST(strftime('%s','now') AS INTEGER) * 1000);

INSERT INTO pv_rows (sheet_id, data, position, created_at, updated_at) VALUES
('committees', '{"name":"Registration & Help Desk","desc":"Check-in, badges, help desk and participant queries"}', 1, 0, 0),
('committees', '{"name":"Hospitality & Guest Relations","desc":"Welcoming guests, speakers and dignitaries"}', 2, 0, 0),
('committees', '{"name":"Meals & Refreshments","desc":"Breakfast, lunch, tea breaks and water"}', 3, 0, 0),
('committees', '{"name":"Stage Management","desc":"Running order, anchors, stage and mic hand-offs"}', 4, 0, 0),
('committees', '{"name":"Procurement","desc":"Buying and tracking material, vendors and quotes"}', 5, 0, 0),
('committees', '{"name":"Venue & Decoration","desc":"Halls, seating, signage and decoration"}', 6, 0, 0),
('committees', '{"name":"Technical & AV","desc":"Sound, projectors, laptops, internet and live stream"}', 7, 0, 0),
('committees', '{"name":"Transport & Logistics","desc":"Pick-ups, drops, parking and material movement"}', 8, 0, 0),
('committees', '{"name":"Media & Publicity","desc":"Posters, social media, photos and press"}', 9, 0, 0),
('committees', '{"name":"Sponsorship & Stalls","desc":"Sponsors, exhibitors and stall allotment"}', 10, 0, 0),
('committees', '{"name":"Finance & Accounts","desc":"Budget, payments, bills and reimbursements"}', 11, 0, 0),
('committees', '{"name":"Discipline & Safety","desc":"Crowd flow, first aid and security"}', 12, 0, 0);

INSERT INTO pv_settings (key, value) VALUES ('project_dirty', '1');
