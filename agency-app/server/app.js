/* The web server: the pages, the API and the live event stream. Only this computer can open it unless you set a password. */
import http from 'node:http';
import { createHmac, randomBytes, randomUUID, timingSafeEqual, createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync, chmodSync, unlinkSync } from 'node:fs';
import { pipeline as pipe } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { extname, join, normalize } from 'node:path';
import { openDb, now, today } from './db.js';
import { AGENTS, BY, CODE_ONLY, PLATFORMS, WEB } from './agents.js';
import { makePlan, MODEL, MODELS, Stop } from './plan.js';
import { makePractice } from './practice.js';
import { makePipeline, versionScenes, cleanImage, cleanCaptions, cleanScript } from './pipeline.js';
import { makeZernio } from './zernio.js';
import { makePublisher, targets } from './publisher.js';
import { dailyCheck, ranked, lessonsText } from './monitor.js';
import { blockers, clean, digest } from './gate.js';
import { makeMore } from './more.js';
import { seedFlows, seedPractice } from './seed.js';
import { makeClipper } from './clipper.js';
import { makeFootage } from './footage.js';
import { addresses, makePlus } from './plus.js';
import { makeExtra } from './extra.js';
import { makeMail } from './mail.js';
import { makeMeta } from './meta.js';
import { allowed, forEditor, makeTeam, startsAgent } from './team.js';
import { makeMaker } from './maker.js';
import { makeProof } from './proof.js';
import { makeToolbox } from './toolbox.js';
import { makeKit } from './skills.js';
import { playable } from './h264.js';

const PUBLIC = new URL('../public/', import.meta.url).pathname;
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const MEDIA = { 'image/png': ['png', [0x89, 0x50, 0x4e, 0x47]], 'image/jpeg': ['jpg', [0xff, 0xd8, 0xff]], 'video/mp4': ['mp4', null], 'video/quicktime': ['mov', null], 'video/webm': ['webm', [0x1a, 0x45, 0xdf, 0xa3]] };
const CSP = "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const DAY = /^\d{4}-\d\d-\d\d$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function createApp({ dir, practice = false, password = '', hosts = [], brain, zernioFetch, ytFetch, speed = 1, timers = true, phonePort = 0, near = addresses, clipFetch, slackFetch, metaFetch, mailOpts, findBrowser, movies, studioAt = 'http://127.0.0.1:4173', quit, claudeEnv, toolFetch, openPage }) {
  const files = join(dir, practice ? 'practice-files' : 'files'); mkdirSync(files, { recursive: true, mode: 0o700 });
  const db = openDb(join(dir, practice ? 'practice.db' : 'agency.db')), secretFile = join(dir, 'keys.json');
  const secrets = () => { try { return JSON.parse(readFileSync(secretFile, 'utf8')); } catch { return {}; } };
  const saveSecret = (k, v) => { const s = secrets(); if (v) s[k] = v; else delete s[k]; writeFileSync(secretFile, JSON.stringify(s), { mode: 0o600 }); chmodSync(secretFile, 0o600); };
  const listeners = new Set(), emit = (type, data = {}) => { const m = `data: ${JSON.stringify({ type, ...data })}\n\n`; for (const r of listeners) r.write(m); };
  const claude = brain ?? (practice ? makePractice(speed) : makePlan({ db, dir, env: claudeEnv, onChange: () => emit('settings') })), plan = claude.check ? claude : null;
  const toolbox = makeToolbox({ db, emit, practice, ytKey: () => practice ? '' : secrets().youtube, fetch: toolFetch, open: openPage }), kit = makeKit({ db, emit });
  const line = makePipeline({ db, brain: claude, emit, practice, toolbox });
  const z = makeZernio({ key: () => practice ? '' : secrets().zernio, fetch: zernioFetch }), pub = makePublisher({ db, z, files, emit });
  seedFlows(db); if (practice) seedPractice(db);
  const meta = makeMeta({ db, secrets, saveSecret, emit, practice, fetch: metaFetch }), mail = makeMail({ db, secrets, saveSecret, emit, practice, opts: mailOpts }), team = makeTeam({ db, emit });
  const more = makeMore({ db, line, emit, practice, meta, ytKey: () => practice ? '' : secrets().youtube, fetch: ytFetch });
  const plus = makePlus({ db, line, z, emit, practice, dir, files, secrets, saveSecret, zernioOn: () => !practice && !!secrets().zernio, mail, keepSkill: id => extra.keepSkill(id) });
  let checking = false;

  async function check() {
    if (checking) return; checking = true; emit('check');
    try { return await dailyCheck(db, z); } catch (e) { db.save('lastCheck', { ...db.setting('lastCheck', {}), failed: now(), problems: [e.message] }); throw e; } finally { checking = false; emit('check'); }
  }
  /** Every minute: planned work, the daily check and posts that are on their way. */
  async function tick(d = new Date()) {
    const day = today(d), t = d.toTimeString().slice(0, 5), auto = db.setting('auto', { on: false, time: '09:00' });
    if (plan) await plan.check(); if (auto.on && hasKey()) for (const at of slots()) if (t >= at && db.setting('auto' + at) !== day) { db.save('auto' + at, day); const i = db.get("SELECT * FROM ideas WHERE state='planned' AND day=? AND (time=? OR time IS NULL) ORDER BY time IS NULL, id LIMIT 1", day, at); line.start(i ? `Make this planned idea: ${i.title}. ${i.note}` : '', i?.id ?? null); if (i) db.update('ideas', i.id, { state: 'making' }); }
    await more.tick(d); await plus.tick(d); await meta.tick(d, t); maker.tick(); extra.tellSlack().catch(e => console.error('Slack:', e.message)); extra.drafts().catch(e => console.error('Drafts:', e.message));
    if (!practice && secrets().zernio) { if (t >= '08:00' && db.setting('checkDay') !== day) { db.save('checkDay', day); await check().catch(() => {}); } await pub.follow(); }
  }

  const postView = r => { const p = { ...JSON.parse(r.data), practice: !!r.practice }; return { ...p, id: r.id, job: r.job, title: r.title, state: r.state, created: r.created, planned: r.planned, blockers: blockers(p, { approval: false }), approved: !!p.approval && p.approval.digest === digest(p), scenes: p.video ? versionScenes(p.video) : [], targets: targets(db, p), sends: db.all('SELECT account,platform,state,url,error,updated FROM sends WHERE post=?', r.id) }; };
  const stepView = s => ({ id: s.id, job: s.job, key: s.key, agent: s.agent, state: s.state, error: s.error, trail: JSON.parse(s.trail), out: s.out ? JSON.parse(s.out) : null, usd: s.usd, tokens: s.tokens, started: s.started, ended: s.ended, task: s.job ? null : s.task, skills: s.proof ? JSON.parse(s.proof).skills ?? [] : [], tools: s.proof ? JSON.parse(s.proof).tools ?? [] : [], by: practice ? 'practice' : s.proof ? JSON.parse(s.proof).by : s.usd > 0 ? 'claude' : 'unknown' });
  const footage = makeFootage({ db, line, emit, files, receive: req => receive(req), getPost: id => { const r = postRow(id); editable(r); return JSON.parse(r.data); }, savePost: (id, p) => pub.put(id, p, { state: 'desk' }) });
  const clipper = makeClipper({ db, secrets, saveSecret, emit, files, practice, fetch: clipFetch, add: footage.add });
  const maker = makeMaker({ db, emit, dir, port: () => server.address()?.port, getPost: id => postRow(id), editable: r => editable(r), find: findBrowser });
  const extra = makeExtra({ db, line, emit, practice, files, secrets, saveSecret, footage, plus, hasKey: () => hasKey(), fetch: slackFetch, movies, studioAt });
  const postRow = id => db.get('SELECT * FROM posts WHERE id=?', id) ?? fail(404, 'That post is gone.');
  const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
  const editable = r => { if (r.state === 'checking') fail(409, 'The agents are checking this post. Wait for them to finish.'); if (['sent', 'published'].includes(r.state) || db.get('SELECT 1 x FROM sends WHERE post=? AND remote IS NOT NULL', r.id)) fail(409, 'This post was already sent, so it cannot be changed here.'); };
  /** The times of a day when a post is made, earliest first. */
  const slots = () => db.setting('slots', null) ?? [db.setting('auto', { time: '09:00' }).time];
  const freeSlot = day => { const used = db.all("SELECT time FROM ideas WHERE day=? AND state!='gone'", day).map(i => i.time); return slots().find(s => !used.includes(s)) ?? slots().at(-1); };
  const lose = p => { p.approval = null; };

  function state() {
    const jobs = db.all('SELECT * FROM jobs ORDER BY id DESC LIMIT 40'), last = jobs.find(j => j.state === 'running') ?? jobs.find(j => j.state !== 'queued'), s = secrets();
    return {
      practice, agents: AGENTS.map(a => ({ id: a.id, name: a.name, team: a.team, job: a.job, goal: a.goal, how: a.how, rules: a.rules, code: CODE_ONLY.has(a.id), own: !!a.own, web: WEB.has(a.id) })), platforms: Object.fromEntries(Object.entries(PLATFORMS).map(([k, v]) => [k, v.name])),
      jobs, steps: [...(last ? db.all('SELECT * FROM steps WHERE job=?', last.id) : []), ...db.all("SELECT * FROM steps WHERE job IS NULL AND (key LIKE 'solo-%' OR state='working') ORDER BY id DESC LIMIT 20")].map(stepView), showing: last?.id ?? null,
      posts: db.all('SELECT * FROM posts ORDER BY id DESC LIMIT 100').map(postView), ideas: db.all("SELECT * FROM ideas WHERE state!='gone' ORDER BY COALESCE(score,0) DESC, id DESC LIMIT 200").map(i => ({ ...i, urls: JSON.parse(i.urls) })),
      asks: db.setting('asks', {}), answers: db.setting('answers', {}), notes: db.setting('notes', {}), brand: db.setting('brand', {}), lessons: db.setting('lessons', []), pillars: db.setting('pillars', {}),
      work: db.all("SELECT agent, COUNT(*) runs, SUM(state='done') done, SUM(state='failed') failed, SUM(usd) usd, MAX(ended) last FROM steps GROUP BY agent"),
      accounts: db.all("SELECT * FROM accounts WHERE state!='gone' ORDER BY platform,name"), lastCheck: db.setting('lastCheck', null), checking,
      settings: { platforms: db.setting('platforms', ['instagram', 'youtube', 'facebook']).filter(p => PLATFORMS[p]), model: db.setting('model', MODEL), used: claude.used?.() ?? 0, cap: claude.cap(), auto: db.setting('auto', { on: false, time: '09:00' }), slots: slots(), currency: db.setting('currency', 'USD'), models: MODELS }, plan: plan?.view() ?? null,
      keys: { claude: hasKey(), zernio: !practice && !!s.zernio, youtube: !practice && !!s.youtube, clipper: clipper.on(), slack: !practice && !!s.slack, mail: mail.on(), meta: meta.on() },
      ...more.view(), ...plus.view(), ...extra.view(), ...mail.view(), ...meta.view(), ...maker.view(), ...toolbox.view(), ...kit.view(), members: team.list(), canQuit: !!quit, phoneOn: plus.phone.on(), server: !!password,
    };
  }

  const hasKey = () => practice || !!brain || plan.ready(), needKey = () => { if (!hasKey()) { plan.check(); fail(409, `${plan.view().why} Open Connections to see the next step.`); } };
  /* When each service last gave a real answer. A key that was never used says so. */
  const services = () => { const s = secrets(), at = k => db.setting(k, null), c = at('lastCheck'), m = at('mailPull'), t = at('metaPull'), last = practice ? null : db.get("SELECT MAX(ended) at FROM steps WHERE state='done' AND json_extract(proof,'$.by')='claude'").at, ok = 'It accepted your key when you connected it.';
    return [['Claude', !practice && hasKey(), last, ''], ['Zernio', !practice && !!s.zernio, c?.at, c?.problems?.[0] ?? ''], ['YouTube', !practice && !!s.youtube, null, ''], ['Email', mail.on(), m?.at, m?.problem ?? ''], ['Meta', meta.on(), t?.at, t?.problems?.[0] ?? ''], ['Slack', !practice && !!s.slack, null, ok], ['Auto Clipper', clipper.on(), null, 'You signed in there.']].map(([name, on, when, note]) => ({ name, on, at: on ? when ?? null : null, note: on ? note : '' })); };
  const proof = makeProof({ db, line, emit, practice, services, toolbox });
  const api = {
    'GET /api/plan': async () => { if (plan) await plan.check(true); emit('settings'); return plan?.view() ?? {}; },
    'GET /api/proof': () => proof.view(),
    'POST /api/proof': (_, b) => { needKey(); proof.start(Array.isArray(b.agents) ? b.agents.map(String) : null).catch(e => console.error('Agent test:', e.message)); },
    'POST /api/proof/stop': () => proof.stop(),
    ...more.api, ...plus.api, ...footage.api, ...clipper.api, ...extra.api, ...meta.api, ...team.api, ...maker.api, ...toolbox.api, ...kit.api,
    'POST /api/mail': (_, b) => mail.connect(b),
    'POST /api/quit': () => { if (!quit) fail(409, 'Stop the app where you started it.'); setTimeout(quit, 300); },
    'POST /api/clipper/connect': () => clipper.connect(`${hosts[0] ? 'https://' + hosts[0] : `http://127.0.0.1:${server.address().port}`}/clipper/back`),
    ...Object.fromEntries(['POST /api/todos/:id/run', 'POST /api/talks/:id/draft', 'POST /api/ask'].map(k => [k, (...a) => { needKey(); return plus.api[k](...a); }])),
    ...Object.fromEntries(['POST /api/footage/:id/post', 'POST /api/footage/:id/look'].map(k => [k, (...a) => { needKey(); return footage.api[k](...a); }])),
    'POST /api/phone': async (_, b) => { if (password) fail(409, 'This server already has a password.'); plus.setPhone(b.on === false ? null : b.password); if (b.on === false) dropPhones(); await openPhone(); emit('computer'); return { places: places() }; },
    'GET /api/phone': () => ({ on: plus.phone.on(), places: places() }),
    'POST /api/posts/:id/notes': (id, b) => { const r = postRow(id), p = JSON.parse(r.data); p.notes = (p.notes ?? []).slice(-60); if (b.text) { const t = clean(b.text, 1000).trim(); if (t) p.notes.push({ id: randomUUID().slice(0, 8), text: t, at: now(), done: false }); } if (b.toggle) p.notes = p.notes.map(n => n.id === b.toggle ? { ...n, done: !n.done } : n); if (b.remove) p.notes = p.notes.filter(n => n.id !== b.remove); if (b.raw !== undefined) { const u = clean(b.raw, 600).trim(); if (u && !/^https:\/\/[^\s"'<>]+$/.test(u)) fail(400, 'Write the full address, starting with https://'); p.raw = u; } db.update('posts', id, { data: JSON.stringify(p) }); emit('post', { id }); },
    'POST /api/wizard': (_, b) => { needKey(); return more.api['POST /api/wizard'](_, b); },
    'POST /api/workflows/:id/run': id => { needKey(); return more.api['POST /api/workflows/:id/run'](id); },
    'GET /api/brain': (_i, _b, who) => { const b = more.api['GET /api/brain'](); return who.role === 'editor' ? { areas: b.areas.filter(a => a !== 'Clients'), items: b.items.filter(i => i.area !== 'Clients') } : b; },
    'GET /api/state': (_i, _b, who) => { const s = { ...state(), me: { name: who.name, role: who.role } }; return who.role === 'editor' ? forEditor(s) : who.role === 'manager' ? { ...s, members: [] } : s; },
    'GET /api/results': () => ({ accounts: db.all("SELECT * FROM accounts WHERE state!='gone'"), days: db.all('SELECT * FROM days ORDER BY date'), posts: ranked(db.all('SELECT * FROM results')).concat(db.all('SELECT * FROM results WHERE views IS NULL')).slice(0, 300), audience: db.all('SELECT * FROM audience ORDER BY value DESC'), lastCheck: db.setting('lastCheck', null) }),
    'GET /api/jobs/:id': id => ({ job: db.get('SELECT * FROM jobs WHERE id=?', id) ?? fail(404, 'That job is gone.'), steps: db.all('SELECT * FROM steps WHERE job=? ORDER BY id', id).map(stepView) }),
    'GET /api/agents/:id': id => ({ steps: db.all('SELECT * FROM steps WHERE agent=? ORDER BY id DESC LIMIT 25', id).map(stepView) }),
    'GET /api/research': () => db.all("SELECT * FROM steps WHERE agent IN ('trend-scout','breakout-analyst','audience-analyst') AND state='done' AND job IS NOT NULL ORDER BY id DESC LIMIT 60").map(stepView),
    'POST /api/jobs': (_, b) => { needKey(); const i = b.idea ? db.get('SELECT * FROM ideas WHERE id=?', b.idea) : null; if (i) db.update('ideas', i.id, { state: 'making' }); return { id: line.start(i ? `Make this idea: ${i.title}. ${i.note}\n${clean(b.brief, 2000)}` : clean(b.brief, 3000), i?.id ?? null) }; },
    'POST /api/jobs/:id/stop': id => line.stop(id),
    'POST /api/jobs/:id/again': id => line.again(id),
    'POST /api/agents/:id/task': (id, b) => { if (!BY[id]) fail(404, 'No such agent.'); if (!clean(b.task).trim()) fail(400, 'Write the task first.'); needKey(); return { step: line.solo(id, clean(b.task, 3000)) }; },
    'POST /api/agents/:id/answer': (id, b) => { if (!BY[id]) fail(404, 'No such agent.'); const a = db.setting('answers', {}), q = db.setting('asks', {}), t = clean(b.text, 1000).trim(); if (!t) fail(400, 'Write an answer first.'); a[id] = [a[id], (q[id] ? q[id] + ' ' : '') + t].filter(Boolean).join('\n').slice(-4000); delete q[id]; db.save('answers', a); db.save('asks', q); emit('settings'); },
    'POST /api/agents/:id/note': (id, b) => { if (!BY[id]) fail(404, 'No such agent.'); const n = db.setting('notes', {}); n[id] = clean(b.text, 3000); db.save('notes', n); emit('settings'); },
    'GET /api/steps/:id': id => stepView(db.get('SELECT * FROM steps WHERE id=?', id) ?? fail(404, 'That run is gone.')),
    'POST /api/steps/:id/stop': id => { const s = db.get('SELECT * FROM steps WHERE id=?', id); if (s?.job) line.stop(s.job); },
    'POST /api/posts/:id/edit': (id, b) => { const r = postRow(id); editable(r); const p = JSON.parse(r.data); const before = JSON.stringify([p.captions, p.image, p.video]);
      if (b.captions) p.captions = { ...p.captions, ...cleanCaptions(b.captions, Object.keys(PLATFORMS)) }; if (b.image) p.image = cleanImage(b.image) ?? p.image;
      if (b.hook || b.body) { p.video.hook = Math.max(1, Math.min(p.video.hooks.length, +b.hook || p.video.hook)); p.video.body = Math.max(1, Math.min(p.video.bodies.length, +b.body || p.video.body)); p.video.cut = null; }
      if (b.script && p.video) { const o = p.video, B = b.script.bodies ?? [], n = cleanScript({ hooks: o.hooks.map((h, i) => ({ ...h, ...b.script.hooks?.[i] })), bodies: o.bodies.map((x, i) => ({ ...x, scenes: x.scenes.map((s, k) => ({ ...s, ...B[i]?.[k] })) })), cta: { ...o.cta, ...b.script.cta } }); if (!n || n.hooks.length !== o.hooks.length) fail(400, 'Every opening needs words.');
        const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null); n.hooks.forEach((h, i) => { if (!same(h, o.hooks[i])) delete p.clips?.['H' + (i + 1)]; }); n.bodies.forEach((x, i) => { if (!same(x, o.bodies[i])) delete p.clips?.['B' + (i + 1)]; }); if (!same(n.cta, o.cta)) delete p.clips?.C; const moved = !same([n.hooks, n.bodies, n.cta], [o.hooks, o.bodies, o.cta]); p.video = { ...o, hooks: n.hooks, bodies: n.bodies, cta: n.cta, cut: moved ? null : o.cut }; }
      if (Array.isArray(b.drop)) for (const k of b.drop) delete p.captions[k];
      if (before !== JSON.stringify([p.captions, p.image, p.video])) { p.media = p.media.filter(m => m.own); lose(p); } pub.put(id, p, { state: 'desk' }); },
    'POST /api/posts/:id/check': (id, b) => { const r = postRow(id); editable(r); line.recheck(id, clean(b.change, 2000).trim()); },
    'POST /api/posts/:id/rights': (id, b) => { const r = postRow(id); editable(r); const p = JSON.parse(r.data); p.rights = b.ok === true; pub.put(id, p); },
    'POST /api/posts/:id/use': (id, b) => { const r = postRow(id); editable(r); const p = JSON.parse(r.data); for (const m of p.media) m.use = m.file === b.file; if (b.remove) p.media = p.media.filter(m => m.file !== b.remove); lose(p); pub.put(id, p, { state: 'desk' }); },
    'POST /api/posts/:id/approve': (id, b, who) => { const n = pub.approve(id, { by: who.name, accounts: Array.isArray(b.accounts) ? b.accounts.map(String) : [], when: b.when || null, extra: b.extra }); if (n) pub.send(id); return { sending: n }; },
    'POST /api/posts/:id/retry': id => { postRow(id); if (!db.get("SELECT 1 x FROM sends WHERE post=? AND remote IS NULL AND state='failed'", id)) fail(409, 'Zernio already has this post. Open Zernio to try the failed platform again.'); pub.send(id); },
    'POST /api/posts/:id/reject': id => { const r = postRow(id); editable(r); const p = JSON.parse(r.data); lose(p); db.run('DELETE FROM sends WHERE post=?', id); pub.put(id, p, { state: 'rejected' }); },
    'POST /api/ideas': (_, b) => { const title = clean(b.title, 120).trim(); if (!title) fail(400, 'Give the idea a name.'); const id = db.insert('ideas', { title, note: clean(b.note, 1000), day: DAY.test(b.day ?? '') ? b.day : null, time: DAY.test(b.day ?? '') ? freeSlot(b.day) : null, state: DAY.test(b.day ?? '') ? 'planned' : 'bank', source: 'you', created: now() }); emit('ideas'); return { id }; },
    'POST /api/ideas/:id': (id, b) => { if (!db.get('SELECT 1 x FROM ideas WHERE id=?', id)) fail(404, 'That idea is gone.'); if ('day' in b) db.update('ideas', id, DAY.test(b.day ?? '') ? { day: b.day, time: TIME.test(b.time ?? '') ? b.time : freeSlot(b.day), state: 'planned' } : { day: null, time: null, state: 'bank' }); if (b.gone) db.update('ideas', id, { state: 'gone' }); emit('ideas'); },
    'POST /api/settings': (_, b) => {
      if (b.brand && typeof b.brand === 'object') db.save('brand', Object.fromEntries(['name', 'color', 'site', 'what', 'audience', 'voice', 'competitors', 'facts', 'never'].map(k => [k, clean(b.brand[k], 6000)])));
      if (Array.isArray(b.platforms)) { const p = b.platforms.filter(x => PLATFORMS[x]); if (!p.length) fail(400, 'Choose at least one platform.'); db.save('platforms', p); }
      if (MODELS[b.model]) db.save('model', b.model); if (b.cap !== undefined) { const c = Number(b.cap); if (!(Number.isInteger(c) && c >= 1 && c <= 500)) fail(400, 'Choose between 1 and 500 runs a day.'); db.save('runCap', c); }
      if (b.auto) { const l = [...new Set(Array.isArray(b.auto.times) ? b.auto.times : [b.auto.time])].filter(Boolean).sort(); if (!l.length || l.length > 6 || !l.every(x => TIME.test(x))) fail(400, 'Choose between one and six times.'); const was = db.setting('auto', { on: false }).on, had = slots(); db.save('auto', { on: b.auto.on === true, time: l[0] }); db.save('slots', l); if (b.auto.on) for (const x of l) if (new Date().toTimeString().slice(0, 5) >= x && !(was && had.includes(x))) db.save('auto' + x, today()); }
      if (['USD', 'INR', 'EUR', 'GBP', 'AED'].includes(b.currency)) db.save('currency', b.currency);
      if (b.pillars && typeof b.pillars === 'object') db.save('pillars', Object.fromEntries(Object.entries(b.pillars).filter(([k]) => /^[0-6]$/.test(k)).map(([k, v]) => [k, clean(v, 40)])));
      if (b.lesson) db.save('lessons', [...db.setting('lessons', []), { text: clean(b.lesson, 400), at: now(), by: 'you' }].slice(-60)); if (b.forget) db.save('lessons', db.setting('lessons', []).filter(l => l.at !== b.forget)); emit('settings'); },
    'POST /api/keys': async (_, b) => { if (practice) fail(409, 'Practice mode does not use keys. Start the real app to add one.');
      if (typeof b.zernio === 'string') { const k = b.zernio.trim(), old = secrets().zernio; if (k && !/^[\w.-]{16,300}$/.test(k)) fail(400, 'That does not look like a Zernio key.'); saveSecret('zernio', k); if (k) try { await check(); } catch (e) { saveSecret('zernio', old); throw e; } }
      if (typeof b.youtube === 'string') { const k = b.youtube.trim(); if (k && !/^[\w-]{30,60}$/.test(k)) fail(400, 'That does not look like a YouTube key. It starts with AIza.'); saveSecret('youtube', k); }
      if (typeof b.meta === 'string') await meta.connect(b.meta.trim());
      emit('settings'); },
    'POST /api/posts/:id/unclip': (id, b) => { const r = postRow(id); editable(r); const p = JSON.parse(r.data); if (p.clips) delete p.clips[b.slot]; lose(p); pub.put(id, p, { state: 'desk' }); },
    'POST /api/check': async () => (await check()) ?? {},
    'POST /api/report': async () => { needKey(); if (!lessonsText(db)) fail(409, 'There are no real results to report on yet.'); return { step: line.solo('analytics-reporter', 'Read the lessons and results above. Say what worked, what did not and what to make next.') }; },
  };
  const routes = Object.entries(api).map(([k, fn]) => { const [m, p] = k.split(' '); return { m, re: new RegExp('^' + p.replace(':id', '([\\w-]+)') + '$'), fn, num: /jobs|posts|ideas|steps|projects|memory|workflows|deals|money|todos|skills|talks|magnets|footage|tests|films|members/.test(p) }; });

  /* ---- sign-in, only used when a password is set for a server that others can reach ---- */
  const salt = db.setting('salt') ?? (() => { const v = randomBytes(32).toString('hex'); db.save('salt', v); return v; })();
  const token = exp => `${exp}.${createHmac('sha256', salt + password).update(String(exp)).digest('hex')}`;
  const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
  const phoneToken = exp => `${exp}.${createHmac('sha256', salt + (plus.phone.get()?.hash ?? '')).update('phone' + exp).digest('hex')}`;
  /* Who is asking: the owner, someone from the team, or nobody. */
  const memberToken = (m, exp) => `m${m.id}.${exp}.${createHmac('sha256', salt + m.hash).update('member' + exp).digest('hex')}`, cookie = (req, n) => new RegExp(`(?:^|; )${n}=([\\w.]+)`).exec(req.headers.cookie ?? '')?.[1];
  const person = req => { const c = cookie(req, 'agencyteam'), [id, exp] = c?.split('.') ?? [], m = /^m\d+$/.test(id ?? '') && team.row(+id.slice(1)); if (m && +exp > Date.now() && same(c, memberToken(m, +exp))) return { name: m.name, role: m.role }; if (!viaPhoneOf(req) && maker.ok(cookie(req, 'agencymaker'))) return { name: 'Maker', role: 'manager' }; return signedIn(req) ? { name: 'You', role: 'owner' } : null; }, viaPhoneOf = req => phones.has(req.socket.server);
  const signedIn = req => { if (req.socket.server !== server && phones.has(req.socket.server)) { const c = /(?:^|; )agencyphone=([\w.]+)/.exec(req.headers.cookie ?? '')?.[1], exp = +c?.split('.')[0]; return plus.phone.on() && !!c && exp > Date.now() && same(c, phoneToken(exp)); } if (!password) return true; const c = /(?:^|; )agency=([\w.]+)/.exec(req.headers.cookie ?? '')?.[1]; const exp = +c?.split('.')[0]; return !!c && exp > Date.now() && same(c, token(exp)); };
  let tries = [];

  const json = (res, status, v) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(v ?? { ok: true })); };
  async function body(req, max = 2e5) { if (!/^application\/json/.test(req.headers['content-type'] ?? '')) fail(415, 'Send JSON.'); let s = '', n = 0; for await (const c of req) { n += c.length; if (n > max) fail(413, 'That is too long.'); s += c.toString('utf8'); } try { const v = JSON.parse(s || '{}'); if (v && typeof v === 'object') return v; } catch { /* below */ } return fail(400, 'That could not be read.'); }

  /** Takes a file from the browser and keeps it only when it really is the kind it says. */
  async function receive(req) {
    const type = (req.headers['content-type'] ?? '').split(';')[0], kind = MEDIA[type]; if (!kind) fail(415, 'Add a PNG, JPG, MP4, MOV or WebM file.');
    const max = type.startsWith('image/') ? 20e6 : 1e9, name = `${randomUUID()}.${kind[0]}`, path = join(files, name); let size = 0, head = Buffer.alloc(0);
    try {
      await pipe(req, new Transform({ transform(c, _e, cb) { size += c.length; if (head.length < 12) head = Buffer.concat([head, c]).subarray(0, 12); cb(size > max ? Object.assign(new Error('That file is too big.'), { status: 413 }) : null, c); } }), createWriteStream(path, { mode: 0o600 }));
      const good = kind[1] ? kind[1].every((x, i) => head[i] === x) : head.subarray(4, 8).toString('latin1') === 'ftyp'; if (!good) fail(415, 'That file is damaged or is a different kind than its name says.');
    } catch (e) { try { unlinkSync(path); } catch { /* not written */ } throw e; }
    return { name, type, size };
  }
  async function upload(req, res, id) {
    editable(postRow(id)); const got = await receive(req), { name, type, size } = req.headers['x-made-by-app'] === '1' ? await playable(join(files, got.name), got) : got, fresh = postRow(id); editable(fresh); const p = JSON.parse(fresh.data), own = req.headers['x-made-by-app'] !== '1', shown = decodeURIComponent(req.headers['x-name'] ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 80) || name;
    const label = clean(decodeURIComponent(req.headers['x-label'] ?? ''), 20);
    const slot = req.headers['x-slot']; if (own && slot) { if (!/^(H[1-5]|B[1-4]|C)$/.test(slot) || !type.startsWith('video/')) fail(400, 'Add a video for this part.'); p.clips = { ...p.clips, [slot]: { file: name, name: shown, type, size } }; p.media = p.media.filter(m => m.own || !m.type.startsWith('video/')); p.rights = false; p.approval = null; pub.put(id, p, { state: 'desk' }); return json(res, 200, { file: name }); }
    p.media = p.media.filter(m => own || m.own || m.label !== label); p.media.forEach(m => m.use = false); p.media.push({ file: name, name: shown, type, size, own, label, use: true, at: now() }); if (own) p.rights = false; p.approval = null;
    pub.put(id, p, { state: 'desk' }); json(res, 200, { file: name });
  }
  function serve(req, res, path, type, cache) {
    const { size, mtimeMs } = statSync(path), tag = `"${size}-${Math.round(mtimeMs)}"`, h = { 'content-type': type, 'cache-control': cache, etag: tag, 'accept-ranges': 'bytes' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, h); return res.end(); }
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? ''); let a = 0, b = size - 1, st = 200;
    if (m && (m[1] || m[2])) { a = m[1] ? +m[1] : Math.max(0, size - +m[2]); b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1; if (a > b) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); } st = 206; h['content-range'] = `bytes ${a}-${b}/${size}`; }
    res.writeHead(st, { ...h, 'content-length': b - a + 1 }); if (req.method === 'HEAD') return res.end(); createReadStream(path, { start: a, end: b }).on('error', () => res.destroy()).pipe(res);
  }

  const handler = async (req, res) => {
    const viaPhone = phones.has(req.socket.server);
    res.setHeader('content-security-policy', CSP); res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'no-referrer'); res.setHeader('cross-origin-resource-policy', 'same-origin');
    try {
      /* A web page elsewhere must not be able to reach this app: only known names, and writes only from our own pages. */
      const host = (req.headers.host ?? '').toLowerCase(), name = host.replace(/:\d+$/, ''); if (!(viaPhone ? [phones.get(req.socket.server)] : ['127.0.0.1', 'localhost', ...hosts]).includes(name)) fail(403, 'Open the app from its own address.');
      const url = new URL(req.url, 'http://app'), path = url.pathname;
      if (!['GET', 'HEAD'].includes(req.method)) { let o; try { o = new URL(req.headers.origin).host.toLowerCase(); } catch { /* none */ } if (o !== host) fail(403, 'This request did not come from the app.'); }
      if (path === '/api/login' && req.method === 'POST') { const b = await body(req); tries = tries.filter(t => t > Date.now() - 15 * 6e4); if (tries.length >= 10) fail(429, 'Too many tries. Wait 15 minutes.'); const days = Date.now() + 30 * 864e5; if (b.name) { const m = (viaPhone ? plus.phone.on() : !!password) && await team.check(b.name, b.password ?? ''); if (!m) { tries.push(Date.now()); fail(401, 'That name or password is not right.'); } res.setHeader('set-cookie', `agencyteam=${memberToken(m, days)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${hosts.length && !viaPhone ? '; Secure' : ''}`); return json(res, 200); } if (viaPhone ? !plus.phone.check(b.password ?? '') : !password || !same(String(b.password ?? ''), password)) { tries.push(Date.now()); fail(401, 'That password is not right.'); } const exp = Date.now() + 30 * 864e5; if (viaPhone) { res.setHeader('set-cookie', `agencyphone=${phoneToken(exp)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000`); return json(res, 200); } res.setHeader('set-cookie', `agency=${token(exp)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${hosts.length ? '; Secure' : ''}`); return json(res, 200); }
      if (path === '/api/logout' && req.method === 'POST') { res.setHeader('set-cookie', ['agency', 'agencyphone', 'agencyteam'].map(n => `${n}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`)); return json(res, 200); }
      const step = !viaPhone && req.method === 'POST' && /^\/api\/maker\/(open|next|at|done)$/.exec(path)?.[1]; if (step) { const b = await body(req); if (!maker.ok(step === 'open' ? b.key : cookie(req, 'agencymaker'))) fail(401, 'Sign in first.'); if (step !== 'open') return json(res, 200, maker.work[step](b)); res.setHeader('set-cookie', `agencymaker=${b.key}; Path=/; HttpOnly; SameSite=Strict`); return json(res, 200); }
      let who = null; if (path.startsWith('/api/') || path.startsWith('/files/')) { who = person(req); if (!who) fail(401, 'Sign in first.'); if (path.startsWith('/api/') && !allowed(who.role, req.method, path)) fail(403, 'Your sign-in may not do this. Ask the owner.'); if (plan && who.role !== 'owner' && startsAgent(req.method, path)) fail(403, "Agents run on the owner's own Claude plan, so only the owner can start them."); }
      if (viaPhone && req.method === 'POST' && ['/api/keys', '/api/phone', '/api/clipper/connect', '/api/mail', '/api/slack', '/api/quit'].includes(path)) fail(403, 'Change this on the computer itself.');
      if (path === '/api/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }); res.write(': open\n\n'); listeners.add(res); const beat = setInterval(() => res.write(': beat\n\n'), 25e3); req.on('close', () => { clearInterval(beat); listeners.delete(res); }); return; }
      const up = /^\/api\/posts\/(\d+)\/file$/.exec(path); if (up && req.method === 'POST') return await upload(req, res, +up[1]);
      if (path === '/api/footage/file' && req.method === 'POST') return json(res, 200, await footage.upload(req));
      if (path === '/clipper/back' && !viaPhone) { let why = ''; try { await clipper.back(url.searchParams); } catch (e) { why = e.message; db.save('clipperError', why); } emit('settings'); res.writeHead(303, { location: why ? '/#connections' : '/#footage' }); return res.end(); }
      for (const r of routes) { const m = r.m === req.method && r.re.exec(path); if (m) return json(res, 200, await r.fn(r.num && m[1] ? +m[1] : m[1], req.method === 'POST' ? await body(req, /\/look$|^\/api\/brain\/file$/.test(path) ? 3e7 : path === '/api/bank' ? 2e6 : 2e5) : null, who)); }
      if (path.startsWith('/api/')) fail(404, 'Not found.');
      if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Not allowed.');
      if (path.startsWith('/files/')) { const f = path.slice(7); if (!/^[\w-]{36}\.(png|jpg|mp4|mov|webm)$/.test(f) || !existsSync(join(files, f))) fail(404, 'Not found.'); return serve(req, res, join(files, f), Object.entries(MEDIA).find(([, v]) => f.endsWith('.' + v[0]))[0], 'private, max-age=31536000, immutable'); }
      const file = normalize(join(PUBLIC, path === '/' ? 'index.html' : decodeURIComponent(path))); if (!file.startsWith(PUBLIC) || !existsSync(file) || !statSync(file).isFile()) fail(404, 'Not found.');
      serve(req, res, file, TYPE[extname(file)] ?? 'application/octet-stream', 'no-cache');
    } catch (e) {
      const status = e.status && e.status < 600 && !(e instanceof Stop) ? e.status : e instanceof Stop ? 409 : e instanceof URIError ? 400 : 500; if (status === 500) console.error(e);
      if (res.headersSent) return res.destroy(); json(res, status, { error: status === 500 ? 'Something went wrong in the app. The Terminal window shows the details.' : e.message });
    }
  };
  /* The phone doors: one for each private address of this computer, each of them behind the phone password. */
  const phones = new Map(), server = http.createServer(handler), phoneAt = () => phonePort || (server.address()?.port ?? 0) + 10;
  const places = () => near().map(a => ({ ...a, url: `http://${a.ip}:${phoneAt()}`, open: [...phones].some(([s, ip]) => ip === a.ip && s.listening) }));
  const dropPhones = () => { for (const s of phones.keys()) { s.close(); s.closeAllConnections(); } phones.clear(); };
  async function openPhone() {
    const want = plus.phone.on() && !password ? near().map(a => a.ip) : []; for (const [s, ip] of phones) if (!want.includes(ip)) { s.close(); s.closeAllConnections(); phones.delete(s); }
    for (const ip of want) if (![...phones.values()].includes(ip)) { const s = http.createServer(handler); phones.set(s, ip); await new Promise(ok => { s.once('error', e => { phones.delete(s); console.error('Phone access:', e.message); ok(); }); s.listen(phoneAt(), ip, ok); }); }
  }
  const timer = timers ? setInterval(() => { tick().catch(e => console.error('Timer:', e.message)); openPhone(); clipper.follow(); }, 15e3) : null;
  return { server, db, line, pub, tick, check, state, more, openPhone, clipper, resume: () => { plan?.check(); plus.resume(); clipper.resume(); maker.resume(); more.resume(); line.resume(); openPhone(); }, async close() { clearInterval(timer); dropPhones(); plan?.close(); toolbox.close(); clipper.close(); maker.close(); plus.close(); more.close(); line.close(); for (const r of listeners) r.end(); await new Promise(r => { server.close(r); server.closeAllConnections(); }); await new Promise(r => setTimeout(r, 30)); db.close(); } };
}
