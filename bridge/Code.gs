/**
 * Pre-Vibrant: Bioventure Connect · Google bridge (Apps Script web app).
 *
 * The dashboard calls this script to
 *   - read the responses of the linked Google Form (or of its response sheet), and
 *   - write a copy of every dashboard tab into the project Google Sheet.
 *
 * Script Property needed: BRIDGE_SECRET (the same value as the Worker secret BRIDGE_SECRET).
 * Deploy: Deploy → New deployment → Web app · Execute as: Me · Who has access: Anyone.
 */

var APP_ = 'previbrant';
var VERSION_ = '2.0.0';
var MAX_SKEW_MS_ = 5 * 60 * 1000;

function doPost(e) {
  var out;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    verify_(body);
    var req = JSON.parse(body.payload);
    out = { ok: true, result: route_(req.action, req.params || {}) };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  out.app = APP_;
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ app: APP_, ok: true, result: { version: VERSION_ } }))
    .setMimeType(ContentService.MimeType.JSON);
}

function verify_(body) {
  var secret = PropertiesService.getScriptProperties().getProperty('BRIDGE_SECRET');
  if (!secret) throw new Error('The Script Property BRIDGE_SECRET is missing.');
  if (!body.ts || !body.payload || !body.sig) throw new Error('Unsigned request.');
  if (Math.abs(Date.now() - Number(body.ts)) > MAX_SKEW_MS_) throw new Error('Request expired. Check the clock.');
  var bytes = Utilities.computeHmacSha256Signature(body.ts + '.' + body.payload, secret, Utilities.Charset.UTF_8);
  var expected = bytes.map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
  if (expected.length !== body.sig.length) throw new Error('Bad signature: BRIDGE_SECRET differs between Cloudflare and Apps Script.');
  var diff = 0;
  for (var i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ body.sig.charCodeAt(i);
  if (diff !== 0) throw new Error('Bad signature: BRIDGE_SECRET differs between Cloudflare and Apps Script.');
}

function route_(action, p) {
  switch (action) {
    case 'ping':
      return { version: VERSION_, runsAs: Session.getEffectiveUser().getEmail(), timeZone: Session.getScriptTimeZone() };
    case 'readResponses':
      return readResponses_(p.url);
    case 'createProject':
      return createProject_(p.title);
    case 'writeProject':
      return withLock_(function () { return writeProject_(p.id, p.tabs); });
    default:
      throw new Error('Unknown action: ' + action);
  }
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Google is busy with another update. Try again in a minute.');
  try { return fn(); } finally { lock.releaseLock(); }
}

// ---- reading responses ---------------------------------------------------------------------------

var CHOICE_TYPES_ = ['MULTIPLE_CHOICE', 'CHECKBOX', 'LIST', 'SCALE', 'RATING', 'GRID', 'CHECKBOX_GRID'];
var SKIP_TYPES_ = ['SECTION_HEADER', 'PAGE_BREAK', 'IMAGE', 'VIDEO'];

function readResponses_(url) {
  if (!url) throw new Error('No form link.');
  if (url.indexOf('/forms/') >= 0) return readForm_(openForm_(url));
  var ss;
  try { ss = SpreadsheetApp.openByUrl(url); } catch (e) {
    throw new Error('Could not open that response sheet. Make sure this Google account can edit it.');
  }
  var formUrl = ss.getFormUrl();
  if (formUrl) {
    try { return readForm_(FormApp.openByUrl(formUrl)); } catch (e) { /* fall back to the sheet */ }
  }
  return readSheet_(ss);
}

function openForm_(url) {
  try { return FormApp.openByUrl(url); } catch (e) {
    throw new Error('Could not open that form. Use the edit link (…/forms/d/…/edit) and make sure this Google account can edit the form.');
  }
}

function answerText_(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) {
    return v.map(function (x) { return Array.isArray(x) ? x.join(' / ') : (x === null ? '' : String(x)); })
      .filter(function (x) { return x !== ''; }).join(', ');
  }
  return String(v);
}

function readForm_(form) {
  var questions = [];
  var items = form.getItems();
  var collectsEmail = false;
  try { collectsEmail = form.collectsEmail(); } catch (e) { collectsEmail = false; }
  if (collectsEmail) questions.push({ title: 'Email address', choice: false });
  items.forEach(function (it) {
    var type = String(it.getType());
    if (SKIP_TYPES_.indexOf(type) >= 0) return;
    questions.push({ title: it.getTitle() || ('Question ' + it.getId()), choice: CHOICE_TYPES_.indexOf(type) >= 0, id: it.getId() });
  });
  var byId = {};
  questions.forEach(function (q) { if (q.id) byId[q.id] = q.title; });

  var responses = form.getResponses().map(function (r) {
    var answers = {};
    if (collectsEmail) answers['Email address'] = r.getRespondentEmail() || '';
    r.getItemResponses().forEach(function (ir) {
      var title = byId[ir.getItem().getId()];
      if (title) answers[title] = answerText_(ir.getResponse());
    });
    return { key: r.getId(), submitted: r.getTimestamp().toISOString(), answers: answers };
  });
  return {
    title: form.getTitle(),
    source: 'form',
    questions: questions.map(function (q) { return { title: q.title, choice: q.choice }; }),
    responses: responses,
  };
}

function readSheet_(ss) {
  var sheets = ss.getSheets();
  var sheet = sheets.filter(function (s) { return /^form responses/i.test(s.getName()); })[0] || sheets[0];
  var values = sheet.getDataRange().getDisplayValues();
  if (values.length < 1) return { title: ss.getName(), source: 'sheet', questions: [], responses: [] };
  var headers = values[0].map(function (h, i) { return String(h).trim() || ('Column ' + (i + 1)); });
  var tsCol = headers.findIndex(function (h) { return /^time\s?stamp$/i.test(h); });
  var raw = sheet.getDataRange().getValues();
  var questions = headers
    .filter(function (_, i) { return i !== tsCol; })
    .map(function (h) { return { title: h, choice: null }; });
  var seen = {};
  var responses = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (row.join('') === '') continue;
    var when = tsCol >= 0 && raw[r][tsCol] instanceof Date ? raw[r][tsCol] : null;
    var base = (when ? when.toISOString() : 'row') + '|' + row.filter(function (_, i) { return i !== tsCol; }).slice(0, 3).join('|');
    var key = base;
    var n = 1;
    while (seen[key]) key = base + '#' + (++n);
    seen[key] = true;
    var answers = {};
    headers.forEach(function (h, i) { if (i !== tsCol) answers[h] = row[i]; });
    responses.push({ key: key, submitted: when ? when.toISOString() : '', answers: answers });
  }
  return { title: ss.getName(), source: 'sheet', questions: questions, responses: responses };
}

// ---- the project sheet --------------------------------------------------------------------------

function createProject_(title) {
  var ss = SpreadsheetApp.create(title || 'Pre-Vibrant: Bioventure Connect · Project sheet');
  return { id: ss.getId(), url: ss.getUrl() };
}

function writeProject_(id, tabs) {
  var ss;
  try { ss = SpreadsheetApp.openById(id); } catch (e) {
    throw new Error('Could not open the project sheet. Make sure this Google account can edit it.');
  }
  var keep = {};
  (tabs || []).forEach(function (t, index) {
    var name = String(t.name).slice(0, 90) || ('Tab ' + (index + 1));
    keep[name] = true;
    var sh = ss.getSheetByName(name) || ss.insertSheet(name, index);
    var width = Math.max(t.headers.length, 1);
    var data = [t.headers.length ? t.headers : ['']].concat(t.rows.map(function (r) {
      var row = r.slice(0, width);
      while (row.length < width) row.push('');
      return row.map(function (v) { return v === null || v === undefined ? '' : String(v); });
    }));
    sh.clearContents();
    if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
    if (sh.getMaxRows() < data.length + 1) sh.insertRowsAfter(sh.getMaxRows(), data.length + 1 - sh.getMaxRows());
    var range = sh.getRange(1, 1, data.length, width);
    range.setNumberFormat('@').setValues(data);
    sh.getRange(1, 1, 1, width).setFontWeight('bold').setBackground('#e6f2ec');
    sh.setFrozenRows(1);
    if (sh.getIndex() !== index + 1) { ss.setActiveSheet(sh); ss.moveActiveSheet(index + 1); }
  });
  // Remove the empty starter tab Google adds to a new spreadsheet.
  ss.getSheets().forEach(function (sh) {
    if (!keep[sh.getName()] && /^(Sheet|Sheet1)$/.test(sh.getName()) && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });
  return { tabs: (tabs || []).length, url: ss.getUrl() };
}

/** Run this once from the editor (select it, then ▶ Run) to grant access and check the setup. */
function checkSetup() {
  var secret = PropertiesService.getScriptProperties().getProperty('BRIDGE_SECRET');
  Logger.log('BRIDGE_SECRET: ' + (secret ? 'set (' + secret.length + ' characters)' : 'MISSING'));
  Logger.log('Runs as: ' + Session.getEffectiveUser().getEmail());
  Logger.log('Time zone: ' + Session.getScriptTimeZone());
  DriveApp.getRootFolder(); // asks for Drive access once, needed to create the project sheet
  FormApp.getActiveForm();
  Logger.log('Bridge ' + VERSION_ + ' is ready.');
}
