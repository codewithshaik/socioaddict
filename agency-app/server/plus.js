/* Tasks, own skills, comments and messages, the funnel, ads, spending, backups and phone access. */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, statfsSync, statSync, unlinkSync } from 'node:fs';
import { cpus, freemem, hostname, networkInterfaces, platform, release, totalmem, uptime } from 'node:os';
import { join } from 'node:path';
import { BY, CODE_ONLY, PLATFORMS } from './agents.js';
import { MODELS } from './claude.js';
import { now, today } from './db.js';
import { clean, isUrl } from './gate.js';

export const PLUS_TABLES = `
CREATE TABLE IF NOT EXISTS todos (id INTEGER PRIMARY KEY, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', agent TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'todo', due TEXT, high INTEGER NOT NULL DEFAULT 0, step INTEGER, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS skills (id INTEGER PRIMARY KEY, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, agents TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS talks (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, remote TEXT NOT NULL, account TEXT NOT NULL, platform TEXT NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', url TEXT, at TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'new', label TEXT, draft TEXT, reply TEXT, deal INTEGER, UNIQUE(kind, remote));
CREATE TABLE IF NOT EXISTS footage (id INTEGER PRIMARY KEY, file TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, secs REAL, title TEXT NOT NULL, words TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'you', key TEXT UNIQUE, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS myagents (id TEXT PRIMARY KEY, data TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS oldskills (id INTEGER PRIMARY KEY, skill INTEGER NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tests (id INTEGER PRIMARY KEY, name TEXT NOT NULL, metric TEXT NOT NULL, items TEXT NOT NULL, learned INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, created TEXT NOT NULL, seen TEXT);
CREATE TABLE IF NOT EXISTS films (id INTEGER PRIMARY KEY, post INTEGER NOT NULL, code TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, error TEXT, created TEXT NOT NULL, ended TEXT);
CREATE TABLE IF NOT EXISTS magnets (id INTEGER PRIMARY KEY, name TEXT NOT NULL, offer TEXT NOT NULL DEFAULT '', url TEXT NOT NULL, tag TEXT NOT NULL UNIQUE, state TEXT NOT NULL DEFAULT 'draft', created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS moves (id INTEGER PRIMARY KEY, deal INTEGER NOT NULL, stage TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ads (name TEXT NOT NULL, platform TEXT NOT NULL, date TEXT NOT NULL, spend REAL NOT NULL, shown INTEGER, clicks INTEGER, leads INTEGER, revenue REAL, PRIMARY KEY(name, platform, date));
`;
/** Columns added after the first version. An older data file gets them on the next start. */
export function migrate(raw) {
  for (const [t, c, d] of [['deals', 'source', "TEXT NOT NULL DEFAULT ''"], ['spend', 'model', "TEXT NOT NULL DEFAULT ''"], ['spend', 'tokens', 'INTEGER NOT NULL DEFAULT 0'], ['ideas', 'time', 'TEXT'], ['jobs', 'footage', 'INTEGER'], ['money', 'key', 'TEXT'], ['creators', 'platform', "TEXT NOT NULL DEFAULT 'youtube'"], ['videos', 'url', "TEXT NOT NULL DEFAULT ''"], ['talks', 'addr', 'TEXT'], ['talks', 'refs', "TEXT NOT NULL DEFAULT ''"], ['talks', 'sent', 'TEXT'], ['talks', 'note', 'TEXT'], ['steps', 'proof', 'TEXT']])
    if (!raw.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c)) raw.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${d}`);
}
const fail = (status, m) => { const e = new Error(m); e.status = status; throw e; };
const DAY = /^\d{4}-\d\d-\d\d$/;
const count = v => v === '' || v == null ? null : Number.isFinite(+v) && +v >= 0 ? Math.round(+v) : fail(400, 'Write the numbers without letters.');
const sum = v => Number.isFinite(+v) && +v >= 0 ? Math.round(+v * 100) / 100 : fail(400, 'Write the amounts as numbers.');

/** The owner's own skills for one agent, added to its instructions. */
export const skillsFor = (db, agent) => { const l = db.all('SELECT * FROM skills WHERE active=1').filter(s => { const a = JSON.parse(s.agents); return !a.length || a.includes(agent); }); for (const s of l) db.run('UPDATE skills SET used=used+1 WHERE id=?', s.id); return l.map(s => `SKILL FROM THE OWNER: ${s.name}\n${s.text}`).join('\n\n'); };
/** Reads the name, the description and the text of a SKILL.md file. */
export function readSkill(t) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(t), get = k => { const v = new RegExp(`^${k}:[ \\t]*(?:[>|][+-]?[ \\t]*\\r?\\n((?:[ \\t]+.*(?:\\r?\\n|$))+)|(.*))`, 'm').exec(m?.[1] ?? ''); return (v?.[1] ?? v?.[2] ?? '').replace(/\s+/g, ' ').trim().replace(/^(["'])(.*)\1$/, '$2'); };
  return { name: get('name'), about: get('description'), text: (m ? m[2] : t).trim() };
}
/** Addresses on the home network, and through Tailscale, where only the owner's own devices can knock. */
export function addresses(nets = networkInterfaces()) {
  const out = []; for (const l of Object.values(nets)) for (const a of l ?? []) { if (a.internal || a.family !== 'IPv4') continue; const [x, y] = a.address.split('.').map(Number); if (x === 100 && y >= 64 && y < 128) out.push({ ip: a.address, kind: 'tailscale' }); else if (x === 10 || (x === 172 && y >= 16 && y < 32) || (x === 192 && y === 168)) out.push({ ip: a.address, kind: 'home' }); }
  return out;
}

export function makePlus({ db, line, z, emit, practice, dir, files, secrets, saveSecret, zernioOn, mail, keepSkill }) {
  const drafting = new Set(); let pulling = false, awake = null, closed = false;

  /* ---- tasks ---- */
  const todo = id => db.get('SELECT * FROM todos WHERE id=?', id) ?? fail(404, 'That task is gone.');
  function runTodo(id) {
    const t = todo(id); if (!t.agent) fail(400, 'Choose an agent for this task first.'); if (t.state === 'doing') fail(409, 'The agent is already working on it.');
    const r = line.soloRun(t.agent, `${t.title}\n${t.note}`.trim()); db.update('todos', id, { state: 'doing', step: r.id, updated: now() }); emit('todos');
    r.done.then(() => 'check', () => 'todo').then(state => { if (!closed) { if (db.get('SELECT state FROM todos WHERE id=?', id)?.state === 'doing') db.update('todos', id, { state, updated: now() }); emit('todos'); } }); return { step: r.id };
  }

  /* ---- comments and messages ---- */
  const talk = id => db.get('SELECT * FROM talks WHERE id=?', id) ?? fail(404, 'That message is gone.');
  const put = r => { const old = db.get('SELECT * FROM talks WHERE kind=? AND remote=?', r.kind, r.remote); if (!old) return db.insert('talks', r); if (r.kind === 'message' && (old.text !== r.text || old.at !== r.at)) db.update('talks', old.id, { text: r.text, at: r.at, state: r.state, draft: null, label: null }); else if (r.kind === 'message' && r.state === 'answered' && old.state === 'new') db.update('talks', old.id, { state: 'answered' }); };
  async function pull() {
    if (practice || pulling) return; if (!zernioOn() && !mail.on()) fail(409, 'Connect Zernio or your mailbox in Connections first.'); pulling = true; const problems = [];
    try {
      if (mail.on()) try { await mail.pull(); } catch (e) { problems.push('Email: ' + e.message); }
      if (zernioOn()) {
      try { for (const p of (await z.commented(new Date(Date.now() - 21 * 864e5).toISOString())).slice(0, 30)) for (const c of await z.comments(p.account, p.id)) if (!c.own) put({ kind: 'comment', remote: c.id, account: p.account, platform: p.platform, who: clean(c.who, 100), text: clean(c.text, 2000), about: clean(p.title, 160), url: c.url ?? p.url, at: c.at, state: c.answered ? 'answered' : 'new' }); } catch (e) { problems.push('Comments: ' + e.message); }
      try { for (const c of await z.conversations()) put({ kind: 'message', remote: c.id, account: c.account, platform: c.platform, who: clean(c.who, 100), text: clean(c.text, 2000), url: c.url, at: c.at, state: c.unread ? 'new' : 'answered' }); } catch (e) { problems.push('Messages: ' + e.message); }
      }
      db.save('lastPull', { at: now(), problems }); return { problems };
    } finally { pulling = false; emit('talks'); }
  }
  async function draft(id) {
    const t = talk(id); if (drafting.has(id)) fail(409, 'A reply is already being written.'); drafting.add(id); emit('talks');
    try {
      const v = await line.step(null, `reply-${id}-${Date.now()}`, 'community-manager', line.context('community-manager', t.text) + `\n\n<work>\n${t.kind === 'comment' ? `A public comment on ${t.platform}, under the post "${t.about}"` : t.kind === 'email' ? `An email with the subject "${t.about}"` : `A direct message on ${t.platform}`}:\n${t.text}\n</work>\n\nSort it, then write a reply in the same language. Leave the reply empty for spam. Set label to "person" when the owner must answer it alone.\n\nReply with one JSON object in exactly this shape and nothing else.\n{"label":"question|praise|complaint|lead|spam|person","reply":"max ${t.kind === 'email' ? 120 : 60} words"}`, { ok: v => typeof v.reply === 'string', web: 0 });
      if (!closed) db.update('talks', id, { draft: clean(v.reply, 1500), label: ['question', 'praise', 'complaint', 'lead', 'spam', 'person'].includes(v.label) ? v.label : 'person' });
    } finally { drafting.delete(id); if (!closed) emit('talks'); }
  }
  /** Sends the owner's own words to one person. The same words to the same person go out once. */
  async function send(id, text) {
    const t = talk(id); text = clean(text, t.kind === 'email' ? 6000 : 1500).trim(); if (!text) fail(400, 'Write the reply first.'); if (practice) { db.update('talks', id, { state: 'answered', reply: text, draft: null, sent: now() }); emit('talks'); return { practice: true }; }
    if (t.kind === 'email') { await mail.send(t, text); db.update('talks', id, { state: 'answered', reply: text, draft: null, note: null, sent: now() }); emit('talks'); return; }
    const key = 'agency-' + createHash('sha256').update(`${t.kind}:${t.remote}:${t.at}:${text}`).digest('hex').slice(0, 40);
    await (t.kind === 'comment' ? z.replyComment(t.remote, text, key) : z.sendMessage(t.remote, text, key)); db.update('talks', id, { state: 'answered', reply: text, draft: null, sent: now() }); emit('talks');
  }

  /* ---- backups: one safe copy of the data each day, without the keys ---- */
  const bdir = join(dir, 'backups'), prefix = practice ? 'practice-' : 'agency-';
  const backups = () => existsSync(bdir) ? readdirSync(bdir).filter(f => f.startsWith(prefix) && f.endsWith('.db')).sort().reverse().map(f => ({ name: f, size: statSync(join(bdir, f)).size })) : [];
  function backup() {
    mkdirSync(bdir, { recursive: true, mode: 0o700 }); const f = join(bdir, `${prefix}${now().slice(0, 19).replace(/[:T]/g, '-')}.db`); if (existsSync(f)) return; db.raw.prepare('VACUUM INTO ?').run(f); chmodSync(f, 0o600);
    for (const b of backups().slice(10)) unlinkSync(join(bdir, b.name)); emit('computer');
  }
  const size = d => { try { return readdirSync(d, { withFileTypes: true }).reduce((s, e) => s + (e.isFile() ? statSync(join(d, e.name)).size : 0), 0); } catch { return 0; } };
  const mac = platform() === 'darwin';
  function keepAwake(on) { if (!on) { awake?.kill(); awake = null; } else if (mac && !awake) { awake = spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }); awake.on('error', () => { awake = null; }); awake.on('exit', () => { awake = null; }); } }

  /* ---- phone access. The password is kept only as a hash. ---- */
  const phone = { get: () => secrets().phone ?? null, on: () => !!secrets().phone, check(p) { const s = secrets().phone; if (!s) return false; return timingSafeEqual(scryptSync(String(p), s.salt, 32), Buffer.from(s.hash, 'hex')); } };

  function usage() {
    const from = today(new Date(Date.now() - 29 * 864e5)), month = today().slice(0, 7);
    return { days: db.all('SELECT day, model, SUM(usd) usd, SUM(tokens) tokens, COUNT(*) calls FROM spend WHERE day>=? GROUP BY day, model ORDER BY day', from), agents: db.all("SELECT agent, SUM(usd) usd, SUM(tokens) tokens, COUNT(*) calls, SUM(CASE WHEN day=? THEN usd ELSE 0 END) today FROM spend WHERE day LIKE ? || '%' GROUP BY agent ORDER BY usd DESC", today(), month), month: db.get("SELECT COALESCE(SUM(usd),0) usd, COALESCE(SUM(tokens),0) tokens, COUNT(*) calls FROM spend WHERE day LIKE ? || '%'", month), posts: db.get("SELECT COUNT(*) n FROM posts WHERE created LIKE ? || '%'", month).n, limits: db.setting('limits', {}), monthCap: db.setting('monthCap', 0), models: MODELS };
  }
  const api = {
    'POST /api/todos': (_, b) => { const title = clean(b.title, 200).trim(); if (!title) fail(400, 'Write the task first.'); if (b.agent && (!BY[b.agent] || CODE_ONLY.has(b.agent))) fail(400, 'Choose an agent from the list.'); const row = { title, note: clean(b.note, 2000), agent: b.agent || '', due: DAY.test(b.due ?? '') ? b.due : null, high: b.high ? 1 : 0, updated: now() }; const id = +b.id ? (todo(+b.id), db.update('todos', +b.id, row), +b.id) : db.insert('todos', { ...row, created: now() }); emit('todos'); return { id }; },
    'POST /api/todos/:id': (id, b) => { const t = todo(id); if (b.gone) db.run('DELETE FROM todos WHERE id=?', id); else if (['todo', 'check', 'done'].includes(b.state)) { if (t.state === 'doing') fail(409, 'The agent is still working on it.'); db.update('todos', id, { state: b.state, updated: now() }); } emit('todos'); },
    'POST /api/todos/:id/run': runTodo,
    'POST /api/skills': (_, b) => { const r = b.file ? readSkill(clean(b.file, 60000)) : b, text = clean(r.text, 20000).trim(), name = clean(r.name || b.name, 80).trim(); if (!name || !text) fail(400, 'A skill needs a name and its instructions.'); const row = { name, about: clean(r.about, 400), text }; if (Array.isArray(b.agents)) row.agents = JSON.stringify(b.agents.filter(a => BY[a] && !CODE_ONLY.has(a))); if (+b.id) { keepSkill(+b.id)(text, name); db.update('skills', +b.id, row); emit('settings'); return { id: +b.id }; } const id = db.insert('skills', { ...row, active: b.file ? 0 : 1, created: now() }); emit('settings'); return { id }; },
    'POST /api/skills/:id': (id, b) => { if (b.gone) { db.run('DELETE FROM oldskills WHERE skill=?', id); db.run('DELETE FROM skills WHERE id=?', id); } else if (typeof b.active === 'boolean') db.update('skills', id, { active: b.active ? 1 : 0 }); emit('settings'); },
    'GET /api/talks': () => ({ talks: db.all('SELECT * FROM talks ORDER BY at DESC LIMIT 300').map(t => ({ ...t, drafting: drafting.has(t.id) })), last: db.setting('lastPull', null), pulling }),
    'GET /api/talks/:id': async id => { const t = talk(id); return { messages: t.kind === 'message' && !practice ? await z.messages(t.remote) : [] }; },
    'POST /api/talks/pull': () => pull(), 'POST /api/talks/:id/draft': draft, 'POST /api/talks/:id/send': (id, b) => send(id, b.text),
    'POST /api/talks/:id/done': id => { talk(id); db.update('talks', id, { state: 'done' }); emit('talks'); },
    'POST /api/talks/:id/lead': id => { const t = talk(id); if (t.deal) return { deal: t.deal }; const deal = db.insert('deals', { name: t.who || 'New lead', contact: t.addr || `${PLATFORMS[t.platform]?.name ?? t.platform}: ${t.who}`, stage: 'lead', note: t.text, source: PLATFORMS[t.platform]?.name ?? 'Email', created: now(), updated: now() }); db.insert('moves', { deal, stage: 'lead', at: now() }); db.update('talks', id, { deal }); emit('deals'); emit('talks'); return { deal }; },
    'POST /api/magnets': (_, b) => { const name = clean(b.name, 120).trim(), url = clean(b.url, 600).trim(); if (!name) fail(400, 'Give it a name.'); if (!isUrl(url)) fail(400, 'Write the full page address, starting with https://'); const row = { name, url, offer: clean(b.offer, 400), state: ['draft', 'live', 'paused'].includes(b.state) ? b.state : 'draft' }; if (+b.id) db.update('magnets', +b.id, row); else { let tag = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'page'; while (db.get('SELECT 1 x FROM magnets WHERE tag=?', tag)) tag = tag.replace(/(-(\d+))?$/, (_m, _a, n) => '-' + (+(n ?? 1) + 1)); db.insert('magnets', { ...row, tag, created: now() }); } emit('deals'); },
    'POST /api/magnets/:id/delete': id => { db.run('DELETE FROM magnets WHERE id=?', id); emit('deals'); },
    'POST /api/ads': (_, b) => { const l = (Array.isArray(b.rows) ? b.rows : [b]).slice(0, 5000).map(r => { const name = clean(r.name, 160).trim(); if (!name || !DAY.test(r.date ?? '')) fail(400, 'Every line needs a campaign and a date.'); return [name, clean(r.platform, 40) || 'Other', r.date, sum(r.spend || 0), count(r.shown), count(r.clicks), count(r.leads), r.revenue === '' || r.revenue == null ? null : sum(r.revenue)]; }); db.raw.exec('BEGIN'); try { for (const r of l) db.run('INSERT OR REPLACE INTO ads VALUES (?,?,?,?,?,?,?,?)', ...r); db.raw.exec('COMMIT'); } catch (e) { db.raw.exec('ROLLBACK'); throw e; } emit('deals'); return { added: l.length }; },
    'POST /api/ads/delete': (_, b) => { db.run('DELETE FROM ads WHERE name=? AND platform=?', String(b.name), String(b.platform)); emit('deals'); },
    'GET /api/usage': usage,
    'POST /api/limits': (_, b) => { if (b.agent) { if (!BY[b.agent]) fail(404, 'No such agent.'); const l = db.setting('limits', {}), v = b.usd === '' || b.usd == null ? null : Number(b.usd); if (v != null && !(v >= 0 && v <= 200)) fail(400, 'Choose a limit between $0 and $200.'); if (v == null) delete l[b.agent]; else l[b.agent] = v; db.save('limits', l); } if (b.month !== undefined) { const m = Number(b.month || 0); if (!(m >= 0 && m <= 5000)) fail(400, 'Choose a monthly limit between $0 and $5,000.'); db.save('monthCap', m); } emit('settings'); },
    'POST /api/ask': async (_, b) => {
      const q = clean(b.q, 600).trim(); if (!q) fail(400, 'Write a question first.'); const w = new Set(q.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []), all = [...db.all('SELECT id, area, title, text, url, at FROM memory ORDER BY id DESC LIMIT 2000'), ...Object.entries(db.setting('brand', {})).filter(([, v]) => v?.trim?.()).map(([k, v]) => ({ id: 'brand-' + k, area: 'Brand', title: k, text: v, url: '', at: null }))];
      const l = all.map(m => { const t = new Set((m.title + ' ' + m.text).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []); let s = 0; for (const x of w) if (t.has(x)) s++; return { m, s }; }).filter(x => x.s).sort((a, c) => c.s - a.s).slice(0, 12).map(x => x.m); if (!l.length) return { text: 'Nothing in the Brain is about this yet.', notes: [] };
      const v = await line.step(null, `brain-${Date.now()}-${randomBytes(3).toString('hex')}`, 'wizard', `<brain>\n${l.map((m, i) => `[${i + 1}] ${m.title}: ${m.text.slice(0, 1500)}`).join('\n\n')}\n</brain>\n\nQUESTION FROM THE OWNER\n${q}\n\nAnswer from the notes above only, in under 120 words. Put the note number in square brackets after each fact, like [2]. If the notes do not answer it, say so.`, { json: false, web: 0 }); return { text: v.text, notes: l.map(m => ({ id: typeof m.id === 'number' ? 'm' + m.id : m.id, title: m.title, url: m.url })) };
    },
    'GET /api/computer': () => { let disk = null; try { const s = statfsSync(dir); disk = { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { /* not known */ } return { name: hostname(), system: mac ? 'macOS' : platform(), release: release(), node: process.version, up: process.uptime(), machineUp: uptime(), cores: cpus().length, memory: { free: freemem(), total: totalmem(), app: process.memoryUsage().rss }, disk, folder: dir, data: statSync(join(dir, practice ? 'practice.db' : 'agency.db')).size, media: size(files), backups: backups(), awake: { can: mac, on: !!awake }, phone: { on: phone.on() } }; },
    'POST /api/backup': backup,
    'POST /api/awake': (_, b) => { if (!mac) fail(409, 'This works on a Mac only.'); db.save('awake', b.on === true); keepAwake(b.on === true); emit('computer'); },
  };
  return {
    api, pull, phone, usage, backup,
    setPhone(p) { if (!p) return saveSecret('phone', null); if (String(p).length < 10) fail(400, 'Use a password of 10 characters or more.'); const salt = randomBytes(16).toString('hex'); saveSecret('phone', { salt, hash: scryptSync(String(p), salt, 32).toString('hex') }); },
    view: () => ({ todos: db.all("SELECT * FROM todos ORDER BY high DESC, due IS NULL, due, id DESC LIMIT 300"), skills: db.all('SELECT * FROM skills ORDER BY id DESC').map(s => ({ ...s, agents: JSON.parse(s.agents), active: !!s.active })), magnets: db.all('SELECT * FROM magnets ORDER BY id DESC'), moves: db.all('SELECT * FROM moves ORDER BY id'), ads: db.all('SELECT * FROM ads ORDER BY date DESC LIMIT 3000'), talksNew: db.get("SELECT COUNT(*) n FROM talks WHERE state='new'").n }),
    async tick(d = new Date()) { if (db.setting('backupDay') !== today(d)) { db.save('backupDay', today(d)); backup(); } if (!practice && (zernioOn() || mail.on()) && Date.now() - Date.parse(db.setting('lastPull', { at: 0 }).at || 0) > 15 * 6e4) await pull().catch(() => {}); },
    resume() { db.run("UPDATE todos SET state='todo' WHERE state='doing'"); db.run("UPDATE talks SET state='new', note='The app closed while this was being sent. Look in your Sent folder before you send it again.' WHERE state='sending'"); if (db.setting('awake')) keepAwake(true); },
    close() { closed = true; awake?.kill(); },
  };
}
