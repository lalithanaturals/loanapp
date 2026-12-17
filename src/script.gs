/**
 * Loan Return Book – email reminders and shared storage
 * Keeps the app's loans in this Google Sheet, emails reminders on the days chosen
 * on the app's Reminders page, and records Paid / Will pay tomorrow from the email.
 *
 * HOW TO INSTALL (about 5 minutes, same as the Salary Book)
 * 1. Go to sheets.google.com and create a blank spreadsheet, e.g. "Loan Book".
 * 2. Extensions > Apps Script. Delete what is there and paste in ALL of this file. Save.
 * 3. Deploy > New deployment > gear icon > Web app.
 *      Execute as: Me.   Who has access: Anyone.
 *    Press Deploy and allow the permissions Google asks for.
 * 4. Copy the Web app URL (it ends in /exec).
 * 5. In the app, open Reminders, paste the URL, enter the email for reminders
 *    and choose a PIN. Use the same URL and PIN on your other phones.
 *
 * Updating later: Deploy > Manage deployments > pencil > New version > Deploy.
 * Version 1.2 starts with reminders OFF after an update from an older version: it forgets
 * the old email address and old email buttons stop working. Choose again in the app.
 * Version 1.3 works out emails after an extra amount has reduced the principal.
 * Forgot the PIN: Project Settings > Script Properties, delete PIN, then connect again.
 *
 * SECURITY: every request needs the PIN (10 wrong tries lock it for 10 minutes).
 * Each email button carries a signature that works for that one payment only.
 * This file is built from src/core.js and src/script.gs. Do not edit the maths here.
 */
const SCRIPT_VERSION = '1.3';
const APP_URL = 'https://lalithanaturals.github.io/loanapp/';
const TZ = 'Asia/Kolkata';

const today = () => Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
//CORE//

// ---------- requests from the app ----------
function doPost(e) {
  let q;
  try { q = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, error: 'Bad request' }); }
  try { return json_(handle_(q)); } catch (x) { return json_({ ok: false, error: String(x && x.message || x) }); }
}
function handle_(q) {
  const P = props_(), set = !!P.getProperty('PIN');
  if (q.action === 'status') return { ok: true, app: 'ln-loan-book', needsSetup: !set, version: SCRIPT_VERSION };
  if (q.action === 'init') {
    return locked_(() => {
      if (P.getProperty('PIN')) return { ok: false, code: 'set', error: 'A PIN is already set. Enter that PIN.' };
      if (!/^\d{6,12}$/.test(String(q.pin || ''))) return { ok: false, error: 'Use 6 to 12 digits for the PIN.' };
      const url = String(q.url || '');
      if (!/^https:\/\/script\.google\.com\/[\w\/.:-]+\/exec$/.test(url)) return { ok: false, error: 'The link must end in /exec.' };
      email_(q.email);
      const salt = Utilities.getUuid();
      P.setProperties({ EMAIL: String(q.email).trim(), URL: url, SECRET: Utilities.getUuid() + Utilities.getUuid(), SALT: salt, PIN: hash_(q.pin, salt), REM: JSON.stringify(REM) });
      trigger_(true);
      return all_();
    });
  }
  if (!set) return { ok: false, code: 'setup', error: 'Finish the setup in the app first.' };
  const cache = CacheService.getScriptCache(), fails = Number(cache.get('fails') || 0);
  if (fails >= 10) return { ok: false, code: 'locked', error: 'Too many wrong PINs. Try again in 10 minutes.' };
  if (hash_(q.pin, P.getProperty('SALT')) !== P.getProperty('PIN')) {
    cache.put('fails', String(fails + 1), 600); Utilities.sleep(500);
    return { ok: false, code: 'pin', error: 'Wrong PIN.' };
  }
  migrate_();
  switch (q.action) {
    case 'pull': return Number(q.ver) === ver_() ? { ok: true, same: true, ver: ver_() } : all_();
    case 'add': {
      let fresh = false;
      const r = locked_(() => { if (!read_()[id_(q.id)]) { put_(q.id, check_(q.id, q.doc)); fresh = true; } trigger_(); return all_(); });
      if (fresh && rem_().on && rem_().save) r.mailed = try_(() => mailLoan_(norm(q.id, q.doc)));
      return r;
    }
    case 'import': {
      let n = 0;
      const r = locked_(() => { const have = read_(); Object.entries(q.docs || {}).forEach(([id, d]) => { if (!have[id_(id)] && norm(id, d)) { put_(id, d); n++; } }); trigger_(); return all_(); });
      if (n && rem_().on && rem_().save) r.mailed = try_(mailAll_);
      return r;
    }
    case 'update': return locked_(() => {
      const old = read_()[id_(q.id)]; if (!old) throw new Error('This loan was deleted on another device.');
      put_(q.id, check_(q.id, merge(old, q.data || {}))); return all_();
    });
    case 'delete': return locked_(() => { drop_(id_(q.id)); return all_(); });
    case 'setEmail': email_(q.email); P.setProperty('EMAIL', String(q.email).trim()); bump_(); return all_();
    case 'setRem': return locked_(() => {
      const c = remNorm(q.cfg), to = String(q.email || '').trim();
      if (c.on || to) email_(to);
      if (to) P.setProperty('EMAIL', to); else P.deleteProperty('EMAIL');
      P.setProperty('REM', JSON.stringify(c)); trigger_(true); bump_(); return all_();
    });
    case 'summary': mailAll_(); return { ok: true };
    case 'test': mailTest_(); return { ok: true };
  }
  return { ok: false, error: 'Unknown action' };
}

// ---------- storage: one row per loan in the "Data" tab ----------
const CHUNK = 45000, PARTS = 4;
function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Data');
  if (!sh) {
    sh = ss.insertSheet('Data');
    sh.getRange(1, 1, 1, PARTS + 2).setValues([['id', 'json', 'json 2', 'json 3', 'json 4', 'updated']]);
    sh.setFrozenRows(1);
  }
  return sh;
}
function rows_() { const sh = sheet_(), n = sh.getLastRow(); return n < 2 ? [] : sh.getRange(2, 1, n - 1, PARTS + 1).getValues(); }
function read_() {
  const o = {};
  rows_().forEach(r => { if (r[0]) try { o[String(r[0])] = JSON.parse(r.slice(1).join('')); } catch (x) {} });
  return o;
}
function put_(id, doc) {
  const s = JSON.stringify(doc);
  if (s.length > CHUNK * PARTS) throw new Error('This loan has too many payments to store.');
  const row = [id]; for (let i = 0; i < PARTS; i++) row.push(s.slice(i * CHUNK, (i + 1) * CHUNK));
  row.push(new Date().toISOString());
  const sh = sheet_(), i = rows_().findIndex(r => String(r[0]) === id);
  const rg = sh.getRange(i < 0 ? sh.getLastRow() + 1 : i + 2, 1, 1, PARTS + 2);
  rg.setNumberFormat('@'); rg.setValues([row]); bump_();
}
function drop_(id) { const i = rows_().findIndex(r => String(r[0]) === id); if (i >= 0) { sheet_().deleteRow(i + 2); bump_(); } }
function check_(id, d) { if (!norm(id, d)) throw new Error('The loan details are not complete.'); return d; }
function id_(v) { const s = String(v || ''); if (!/^[\w-]{1,60}$/.test(s)) throw new Error('Bad loan id'); return s; }
function props_() { return PropertiesService.getScriptProperties(); }
function ver_() { return Number(props_().getProperty('VER') || 0); }
function bump_() { props_().setProperty('VER', String(ver_() + 1)); }
function all_() { return { ok: true, ver: ver_(), loans: read_(), email: props_().getProperty('EMAIL') || '', rem: rem_(), sent: props_().getProperty('SENT') || '', version: SCRIPT_VERSION }; }
function loans_() { return Object.entries(read_()).map(([id, d]) => norm(id, d)).filter(Boolean); }
function locked_(fn) { const k = LockService.getScriptLock(); k.waitLock(20000); try { const r = fn(); SpreadsheetApp.flush(); return r; } finally { k.releaseLock(); } }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function email_(v) { if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(String(v || '').trim())) throw new Error('Enter one valid email address.'); }
function hash_(v, salt) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + String(v || ''))); }
function sig_(id, due) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(id + '|' + due, props_().getProperty('SECRET'))).replace(/=+$/, ''); }
function try_(fn) { try { fn(); return true; } catch (x) { console.error(x); return false; } }
function rem_() { const t = props_().getProperty('REM'); return remNorm(t ? JSON.parse(t) : null); }
/* one daily timer while reminders are on, none while they are off */
function trigger_(again) {
  const c = rem_(), mine = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'dailyReminders');
  if (c.on && !again && mine.length) return;
  mine.forEach(t => ScriptApp.deleteTrigger(t));
  if (c.on) ScriptApp.newTrigger('dailyReminders').timeBased().everyDays(1).atHour(c.hour).inTimezone(TZ).create();
}
/* first run after an update from 1.0 or 1.1: forget the old address, stop the old timer and the old buttons */
function migrate_() {
  const P = props_();
  if (!P.getProperty('PIN') || P.getProperty('REM')) return;
  P.setProperties({ REM: JSON.stringify(Object.assign({}, REM, { on: false })), SECRET: Utilities.getUuid() + Utilities.getUuid() });
  P.deleteProperty('EMAIL'); trigger_(true); bump_();
}

// ---------- the daily reminder ----------
function dailyReminders() {
  const k = LockService.getScriptLock(); k.waitLock(20000);
  try {
    const P = props_(), t = today();
    migrate_();
    const c = rem_();
    if (!P.getProperty('PIN') || !c.on || !P.getProperty('EMAIL') || P.getProperty('SENT') === t) return;
    const due = mailFor(loans_(), c, t);
    if (due.length) {
      const sum = due.reduce((a, x) => a + x.r.left, 0);
      const subject = due.length === 1 ? rs(sum) + ' ' + whenT(due[0].n).toLowerCase() + ' to ' + due[0].l.who : due.length + ' loan payments, ' + rs(sum);
      send_(subject, 'Loan payments', due.map(payCard_).join(''), due.map(x => x.when + ': ' + rs(x.r.left) + ' to ' + x.l.who + '\nPaid: ' + link_(x.l.id, x.r.date, 'paid') + '\nWill pay tomorrow: ' + link_(x.l.id, x.r.date, 'later')).join('\n\n'));
    }
    P.setProperty('SENT', t);
  } finally { k.releaseLock(); }
}
function link_(id, due, act) { return props_().getProperty('URL') + '?l=' + encodeURIComponent(id) + '&d=' + due + '&a=' + act + '&t=' + sig_(id, due); }

// ---------- email look (NeoPOP) ----------
const FONT = 'font-family:Urbanist,Arial,sans-serif;';
function btn_(href, text, bg, edge) { return '<a href="' + esc(href) + '" style="' + FONT + 'display:block;background:' + bg + ';color:#0d0d0d;font-weight:800;font-size:16px;text-align:center;text-decoration:none;padding:14px 8px;border:1px solid #0d0d0d;border-right:4px solid ' + edge + ';border-bottom:4px solid ' + edge + '">' + text + '</a>'; }
function line_(a, b) { return '<tr><td style="' + FONT + 'padding:7px 0;border-top:1px solid #ddd;color:#5c5c5c;font-size:15px">' + esc(a) + '</td><td align="right" style="' + FONT + 'padding:7px 0;border-top:1px solid #ddd;font-weight:700;font-size:15px;color:#0d0d0d">' + esc(b) + '</td></tr>'; }
function box_(head, colour, inner) { return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #0d0d0d;border-right:4px solid #0d0d0d;border-bottom:4px solid #0d0d0d;margin:0 0 20px"><tr><td style="' + FONT + 'background:' + colour + ';color:#0d0d0d;font-weight:800;font-size:17px;padding:11px 16px;border-bottom:1px solid #0d0d0d">' + esc(head) + '</td></tr><tr><td style="' + FONT + 'padding:16px;color:#0d0d0d;font-size:15px;line-height:1.5">' + inner + '</td></tr></table>'; }
function table_(rows) { return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + rows + '</table>'; }
function payCard_(x) {
  const l = x.l, r = x.r;
  return box_(x.when + ': ' + l.who, x.n > 0 ? '#7ad7ff' : x.n < 0 ? '#ff9ad5' : '#ffb057',
    '<div style="font-size:38px;font-weight:800;line-height:1.1;margin-bottom:12px">' + rs(r.left) + '</div>' +
    table_(line_('Due date', fdw(r.date)) + (l.phone ? line_('Mobile', l.phone) : '') + line_('Loan', rs(l.amount) + ' at ' + rateT(l)) + (x.late ? line_('Overdue on this loan', rs(x.late)) : '')) +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px"><tr><td width="49%" valign="top">' + btn_(link_(l.id, r.date, 'paid'), 'Paid', '#06c270', '#03683c') + '</td><td width="2%"></td><td width="49%" valign="top">' + btn_(link_(l.id, r.date, 'later'), 'Will pay tomorrow', '#ffffff', '#0d0d0d') + '</td></tr></table>');
}
function send_(subject, title, body, plain) {
  if (!props_().getProperty('EMAIL')) throw new Error('Enter an email address for reminders first.');
  MailApp.sendEmail({ to: props_().getProperty('EMAIL'), subject: subject, name: 'Loan Return Book', body: plain + '\n\nOpen the app: ' + APP_URL,
    htmlBody: '<div style="background:#f3f3f3;padding:20px 10px"><div style="max-width:560px;margin:0 auto"><div style="' + FONT + 'background:#e5fe40;color:#0d0d0d;border:1px solid #0d0d0d;padding:16px;font-size:24px;font-weight:800;margin-bottom:20px">' + esc(title) + '</div>' + body + btn_(APP_URL + '#dashboard', 'Open the app', '#e5fe40', '#0d0d0d') + '</div></div>' });
}
function dates_(rows) { return table_(rows.slice(0, 12).map(r => line_(fdw(r.date), rs(r.left > 0 ? r.left : r.pay))).join('')) + (rows.length > 12 ? '<p style="margin:10px 0 0">And ' + (rows.length - 12) + ' more, listed in the app.</p>' : ''); }
function mailLoan_(l) {
  const s = status(l), p = s.p, open = p.open, up = p.rows.filter(r => r.left > 0);
  const facts = [['Amount taken', rs(l.amount) + ' on ' + fd(l.start)]].concat(l.phone ? [['Mobile', l.phone]] : [], [['Interest', rateT(l)], ['Repaying', wayT(l)], ['Kept for', tenT(l)]], open ? [] : [['Total interest', rs(p.interest)], ['Total to return', rs(p.total)], ['Last date', fd(p.end)]], l.note ? [['Used for', l.note]] : []);
  const when = !s.next && !open ? 'Nothing is left to pay.' : !s.next ? 'This loan has no set payment dates, so there are no reminders for it.' : daily(l) ? 'You get a reminder for each day.' : 'Your reminders: ' + remText(rem_());
  send_('Loan saved: ' + rs(l.amount) + ' from ' + l.who, 'Loan saved', box_(l.who, '#ff9ad5', table_(facts.map(f => line_(f[0], f[1])).join('')) + '<p style="margin:14px 0 0;font-weight:700">' + esc(say(l, p)) + '</p>') +
    (up.length ? box_('Payment dates', '#5fe3a1', dates_(up)) : '') + '<p style="' + FONT + 'font-size:15px;color:#0d0d0d">' + when + '</p>',
    'Loan from ' + l.who + '\n' + facts.map(f => f[0] + ': ' + f[1]).join('\n') + '\n' + say(l, p) + '\n' + when);
}
function mailAll_() {
  const S = loans_().filter(l => !l.closed).map(l => ({ l, s: status(l) })), owe = S.reduce((a, x) => a + x.s.close.total, 0);
  const row = x => [['Amount taken', rs(x.l.amount) + ' on ' + fd(x.l.start)], ['Paid so far', rs(x.s.paid)], ['Next payment', x.s.next ? rs(x.s.next.left) + ' on ' + fd(x.s.next.date) : 'None']].concat(x.s.late ? [['Overdue', rs(x.s.late)]] : [], [['To close today', rs(x.s.close.total)]]);
  send_('Loan summary: ' + rs(owe) + ' to clear everything today', 'Loan summary, ' + fd(today()), '<div style="' + FONT + 'background:#6a35ff;color:#fff;padding:18px;margin-bottom:20px"><div style="font-size:15px">To clear every loan today</div><div style="font-size:38px;font-weight:800;line-height:1.15">' + rs(owe) + '</div></div>' +
    (S.map(x => box_(x.l.who, '#ff9ad5', table_(row(x).map(f => line_(f[0], f[1])).join('')))).join('') || '<p style="' + FONT + 'color:#0d0d0d">There are no open loans.</p>'),
    S.map(x => x.l.who + '\n' + row(x).map(f => f[0] + ': ' + f[1]).join('\n')).join('\n\n') || 'There are no open loans.');
}
function mailTest_() { send_('Loan reminders are working', 'Test email', box_('It works', '#5fe3a1', esc('Payment reminders will come to this address. ' + hourT(rem_().hour) + '. ' + remText(rem_()))), 'Payment reminders will come to this address.'); }

// ---------- the Paid and Will pay tomorrow buttons ----------
function doGet(e) {
  const q = e && e.parameter || {};
  if (!q.l) return ContentService.createTextOutput('Loan Return Book reminders are running.');
  const arg = JSON.stringify({ l: String(q.l), d: String(q.d), a: String(q.a), t: String(q.t) }).replace(/</g, '\\u003c');
  // The page records the answer itself, so mail scanners that only open links change nothing
  return HtmlService.createHtmlOutput('<style>body{margin:0;background:#e5fe40;color:#0d0d0d;font:500 17px/1.5 Urbanist,Arial,sans-serif;display:grid;place-items:center;min-height:100vh}main{box-sizing:border-box;width:min(420px,calc(100% - 32px));background:#fff;border:1px solid #0d0d0d;box-shadow:5px 5px 0 #0d0d0d;padding:26px;text-align:center}h1{font-size:28px;line-height:1.15;margin:0 0 8px}button,a{display:block;box-sizing:border-box;width:100%;margin-top:14px;padding:14px;border:1px solid #0d0d0d;background:#fff;color:#0d0d0d;font:800 16px Arial,sans-serif;text-decoration:none;box-shadow:3px 3px 0 #0d0d0d;cursor:pointer}a{background:#06c270}[hidden]{display:none}</style>' +
    '<main><h1 id="h">Saving…</h1><p id="p">One moment.</p><button id="u" hidden>Undo</button><a href="' + APP_URL + '#loans" target="_top">Open the app</a></main>' +
    '<script>var q=' + arg + ';function go(x){google.script.run.withSuccessHandler(function(r){h.textContent=r.title;p.textContent=r.text;u.hidden=!r.undo}).withFailureHandler(function(){h.textContent="Not saved";p.textContent="Please open the email and press the button again."}).mailAct(x)}var h=document.getElementById("h"),p=document.getElementById("p"),u=document.getElementById("u");u.onclick=function(){u.hidden=true;h.textContent="Undoing…";go({l:q.l,d:q.d,a:"undo-"+q.a,t:q.t})};go(q)</script>')
    .setTitle('Loan Return Book').addMetaTag('viewport', 'width=device-width,initial-scale=1');
}
function mailAct(q) {
  const id = String(q && q.l || ''), due = String(q && q.d || ''), act = String(q && q.a || '');
  if (!props_().getProperty('SECRET') || !okDate(due) || String(q.t) !== sig_(id, due)) return { title: 'This link does not work', text: 'Open the latest reminder email, or use the app.' };
  return locked_(() => {
    const doc = read_()[id], l = doc && norm(id, doc);
    if (!l) return { title: 'Loan not found', text: 'It may have been deleted in the app.' };
    const pid = 'mail-' + due, had = l.pays.find(p => p.pid === pid), save = d => put_(id, check_(id, merge(doc, d)));
    if (act === 'undo-paid') { if (had) save({ pays: { [pid]: null }, closed: '' }); return { title: 'Undone', text: 'The payment to ' + l.who + ' is not marked as paid.' }; }
    if (act === 'undo-later') { save({ promise: null }); return { title: 'Undone', text: 'The payment is still due on ' + fd(due) + '.' }; }
    const r = status(l, due).p.rows.find(x => x.date === due);
    if (had) return { title: 'Already marked as paid', text: rs(had.amt) + ' to ' + l.who + ', on ' + fd(had.date) + '.', undo: act === 'paid' };
    if (l.closed || !r || r.left <= 0) return { title: 'Nothing left to pay', text: 'The app already has this payment to ' + l.who + '.' };
    if (act === 'later') { const on = addD(today(), 1); save({ promise: { due: due, on: on } }); return { title: 'OK, tomorrow', text: 'A new reminder for ' + rs(r.left) + ' to ' + l.who + ' will come on ' + fdw(on) + '.', undo: true }; }
    if (act !== 'paid') return { title: 'This link does not work', text: 'Open the latest reminder email, or use the app.' };
    const pay = { pays: { [pid]: { amt: r.left, date: today(), to: '', via: 'email' } }, promise: null };
    if (l.tenure && status(norm(id, merge(doc, pay))).rest <= 0) pay.closed = today();
    save(pay);
    return { title: 'Marked as paid', text: rs(r.left) + ' to ' + l.who + '. ' + (pay.closed ? 'That was the last payment, so the loan is closed.' : 'The app is updated.'), undo: true };
  });
}
