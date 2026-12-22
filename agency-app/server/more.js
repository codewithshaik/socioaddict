/* The Wizard, the shared Brain, workflows, tracked creators, deals and money. */
import { AGENTS, BY, CODE_ONLY } from './agents.js';
import { Stop } from './claude.js';
import { now, today } from './db.js';
import { clean, isUrl } from './gate.js';
import { ranked } from './monitor.js';

export const TABLES = `
CREATE TABLE IF NOT EXISTS projects (id INTEGER PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'active', created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, project INTEGER NOT NULL REFERENCES projects(id), who TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ptasks (id INTEGER PRIMARY KEY, project INTEGER NOT NULL REFERENCES projects(id), agent TEXT NOT NULL, task TEXT NOT NULL, step INTEGER, job INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memory (id INTEGER PRIMARY KEY, area TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workflows (id INTEGER PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0, time TEXT NOT NULL DEFAULT '09:00', days TEXT NOT NULL DEFAULT '[1,2,3,4,5]', created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, workflow INTEGER NOT NULL REFERENCES workflows(id), state TEXT NOT NULL, data TEXT NOT NULL, error TEXT, started TEXT NOT NULL, ended TEXT);
CREATE TABLE IF NOT EXISTS creators (id TEXT PRIMARY KEY, handle TEXT NOT NULL, name TEXT NOT NULL, followers INTEGER, uploads TEXT, error TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS videos (id TEXT PRIMARY KEY, creator TEXT NOT NULL REFERENCES creators(id), title TEXT NOT NULL, published TEXT NOT NULL, views INTEGER, likes INTEGER, comments INTEGER, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS deals (id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', value REAL NOT NULL DEFAULT 0, stage TEXT NOT NULL, country TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS money (id INTEGER PRIMARY KEY, date TEXT NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL, label TEXT NOT NULL, category TEXT NOT NULL DEFAULT '');
`;
export const STAGES = ['lead', 'talking', 'offer', 'won', 'lost'];
export const AREAS = ['Brand', 'Research', 'Answers', 'Clients', 'Notes', 'Lessons', 'Posts', 'Results', 'Creators'];
const fail = (status, m) => { const e = new Error(m); e.status = status; throw e; };
const words = t => new Set(String(t).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

/** Saves one thing to the shared memory. The same page or the same words are kept once. */
export function remember(db, { area, title, text, url = '', source }) {
  title = clean(title, 140).trim(); text = clean(text, 4000).trim(); if (!title && !text) return null;
  const old = url ? db.get('SELECT id FROM memory WHERE url=? AND title=?', url, title) : db.get('SELECT id FROM memory WHERE title=? AND text=?', title, text);
  if (old) { db.update('memory', old.id, { at: now() }); return old.id; }
  return db.insert('memory', { area: AREAS.includes(area) ? area : 'Notes', title: title || text.slice(0, 80), text, url: isUrl(url) ? url : '', source, at: now() });
}
/** The few memories that fit this task. What the owner wrote counts more than what an agent found. */
export function recall(db, about, n = 8) {
  const w = words(about), rows = db.all('SELECT * FROM memory ORDER BY id DESC LIMIT 1500'), day = Date.now();
  const hit = rows.map(r => { const m = words(r.title + ' ' + r.text); let s = 0; for (const x of w) if (m.has(x)) s++; const age = (day - Date.parse(r.at)) / 864e5; return { r, s: s + (r.source === 'you' ? 1.5 : 0) - (r.area === 'Research' ? age / 14 : age / 120) }; }).filter(x => x.s > .5).sort((a, b) => b.s - a.s).slice(0, n).map(x => x.r);
  for (const r of hit) db.run('UPDATE memory SET used=used+1 WHERE id=?', r.id);
  return hit.map(r => `- [${r.area}, ${r.at.slice(0, 10)}, ${r.source === 'you' ? 'from the owner' : 'found by an agent, check before use'}] ${r.title}: ${r.text.slice(0, 500)}${r.url ? ` (${r.url})` : ''}`).join('\n');
}

const NODE = new Set(['start', 'agent', 'make', 'wait', 'remember']);
export function cleanFlow(d) {
  const nodes = (Array.isArray(d?.nodes) ? d.nodes : []).slice(0, 40).filter(n => NODE.has(n?.type)).map(n => ({ id: String(n.id).replace(/\W/g, '').slice(0, 20), type: n.type, agent: BY[n.agent] && !CODE_ONLY.has(n.agent) ? n.agent : null, task: clean(n.task, 1500), x: Math.round(+n.x || 0), y: Math.round(+n.y || 0) })), ids = new Set(nodes.map(n => n.id));
  if (ids.size !== nodes.length || nodes.filter(n => n.type === 'start').length !== 1) fail(400, 'A workflow needs one start, and each step its own place.');
  const seen = new Set(), edges = (Array.isArray(d.edges) ? d.edges : []).filter(e => { const k = e?.join('>'); if (!ids.has(e?.[0]) || !ids.has(e?.[1]) || e[0] === e[1] || seen.has(k)) return false; seen.add(k); return true; }).map(e => [e[0], e[1]]);
  const left = new Map(nodes.map(n => [n.id, edges.filter(e => e[1] === n.id).length])), q = nodes.filter(n => !left.get(n.id)).map(n => n.id); let done = 0; while (q.length) { const id = q.pop(); done++; for (const [a, b] of edges) if (a === id) { left.set(b, left.get(b) - 1); if (!left.get(b)) q.push(b); } }
  if (done !== nodes.length) fail(400, 'This workflow goes round in a circle. Remove one of the lines.');
  return { nodes, edges };
}
const median = v => { v = [...v].sort((a, b) => a - b); const n = v.length; return n ? n % 2 ? v[n >> 1] : (v[n / 2 - 1] + v[n / 2]) / 2 : 0; };

export function makeMore({ db, line, brain, emit, practice, ytKey, meta, fetch: get = globalThis.fetch }) {
  let closed = false; const active = new Set();

  /* ---- the Wizard ---- */
  const said = (project, who, text) => { db.insert('messages', { project, who, text: clean(text, 6000), at: now() }); db.update('projects', project, { updated: now() }); emit('project', { id: project }); };
  const outcome = t => { if (t.step) { const s = db.get('SELECT state,out,error FROM steps WHERE id=?', t.step); return { state: s?.state ?? 'failed', text: s?.out ? JSON.parse(s.out).text ?? JSON.parse(s.out).summary : s?.error }; } const j = db.get('SELECT state,stage,error FROM jobs WHERE id=?', t.job); return { state: j ? { done: 'done', failed: 'failed', stopped: 'failed' }[j.state] ?? 'working' : 'failed', text: j?.state === 'done' ? 'The post is on your desk.' : j?.error ?? (j ? `${j.stage} is working.` : '') }; };
  const SHAPE = '{"title":"max 6 words, names this project","reply":"your answer to the owner, plain words, under 120 words","tasks":[{"agent":"id from the list","task":"one clear task"}],"make":"a brief for one full post, or empty","remember":[{"title":"max 10 words","text":"a lasting fact the owner told you"}]}';
  async function think(project, extra) {
    const msgs = db.all('SELECT * FROM messages WHERE project=? ORDER BY id DESC LIMIT 14', project).reverse(), tasks = db.all('SELECT * FROM ptasks WHERE project=? ORDER BY id DESC LIMIT 12', project).reverse(), last = msgs.findLast(m => m.who === 'you')?.text ?? '';
    const desk = db.all("SELECT title FROM posts WHERE state='desk'").map(p => p.title), prompt = line.context('wizard', last) + `\n\nTHE AGENTS YOU CAN GIVE TASKS TO\n${AGENTS.filter(a => !CODE_ONLY.has(a.id) && a.id !== 'wizard').map(a => `${a.id}: ${a.job} (${a.team})`).join('\n')}\n\nPOSTS WAITING FOR THE OWNER: ${desk.join('; ') || 'none'}\n\nTHIS PROJECT SO FAR\n${msgs.map(m => `${m.who === 'you' ? 'OWNER' : 'YOU'}: ${m.text}`).join('\n')}\n\n<work>\n${tasks.map(t => { const o = outcome(t); return `${t.agent}: ${t.task}\nState: ${o.state}\n${String(o.text ?? '').slice(0, 1800)}`; }).join('\n\n') || 'No tasks yet.'}\n</work>\n\n${extra}\n\nReply with one JSON object in exactly this shape and nothing else.\n${SHAPE}`;
    return line.step(null, `wizard-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, 'wizard', prompt, { ok: v => typeof v.reply === 'string' });
  }
  function talk(project, text) {
    text = clean(text, 4000).trim(); if (!text) fail(400, 'Write something to the Wizard first.');
    const id = project && db.get('SELECT id FROM projects WHERE id=?', project)?.id || db.insert('projects', { title: text.split('\n')[0].slice(0, 60), created: now(), updated: now() }); if (active.has(id)) fail(409, 'The Wizard is still answering here.');
    active.add(id); db.update('projects', id, { state: 'active' }); said(id, 'you', text); const first = !project;
    (async () => {
      let v; try { v = await think(id, 'Answer the owner. Give tasks only when work is needed, at most five, each to the agent whose job it is. Use "make" only when the owner wants a finished post or video: it runs every department and ends on their desk. You cannot publish: only the owner can approve.'); } catch (e) { if (!closed) said(id, 'app', e.message); return; } finally { active.delete(id); emit('project', { id }); }
      if (first && v.title) db.update('projects', id, { title: clean(v.title, 60) }); said(id, 'wizard', v.reply);
      for (const m of (Array.isArray(v.remember) ? v.remember : []).slice(0, 5)) if (m?.text) remember(db, { area: 'Answers', title: m.title, text: m.text, source: 'you' });
      const mine = []; for (const t of (Array.isArray(v.tasks) ? v.tasks : []).slice(0, 5)) if (BY[t?.agent] && !CODE_ONLY.has(t.agent) && t.agent !== 'wizard' && t.task) { const r = line.soloRun(t.agent, clean(t.task, 2000)); db.insert('ptasks', { project: id, agent: t.agent, task: clean(t.task, 2000), step: r.id, at: now() }); mine.push(r.done); }
      if (typeof v.make === 'string' && v.make.trim()) db.insert('ptasks', { project: id, agent: 'orchestrator', task: clean(v.make, 2000), job: line.start(v.make), at: now() });
      emit('project', { id }); if (!mine.length) return;
      await Promise.allSettled(mine); if (closed || active.has(id)) return; active.add(id); emit('project', { id });
      try { const o = await think(id, 'Your agents have finished. Tell the owner the outcome: the answer first, then what failed or could not be checked, then the one next step. Keep links that prove a fact. Leave tasks and make empty.'); said(id, 'wizard', o.reply); } catch (e) { if (!closed) said(id, 'app', e.message); } finally { active.delete(id); emit('project', { id }); }
    })().catch(e => console.error('Wizard:', e.message));
    return { id };
  }

  /* ---- workflows ---- */
  const flow = id => { const w = db.get('SELECT * FROM workflows WHERE id=?', id) ?? fail(404, 'That workflow is gone.'); return { ...w, ...JSON.parse(w.data) }; };
  const waitJob = id => new Promise((ok, no) => { const t = setInterval(() => { if (closed) return clearInterval(t); const j = db.get('SELECT state,error FROM jobs WHERE id=?', id); if (['queued', 'running'].includes(j?.state)) return; clearInterval(t); j?.state === 'done' ? ok('The post is on your desk.') : no(new Stop('job', j?.error ?? 'The job stopped.')); }, 300); });
  async function go(runId) {
    const r = db.get('SELECT * FROM runs WHERE id=?', runId), w = flow(r.workflow), d = JSON.parse(r.data), put = () => { if (!closed) { db.update('runs', runId, { data: JSON.stringify(d) }); emit('run', { id: runId }); } }, parents = id => w.edges.filter(e => e[1] === id).map(e => e[0]);
    db.update('runs', runId, { state: 'working', error: null, ended: null });
    const one = async n => {
      const s = d[n.id] = { state: 'working' }; put(); const got = parents(n.id).map(p => d[p]?.out).filter(Boolean).join('\n\n').slice(0, 9000);
      try {
        if (n.type === 'start') s.out = '';
        else if (n.type === 'agent') { if (!n.agent) throw new Stop('input', 'Choose an agent for this step.'); const x = line.soloRun(n.agent, `${n.task || BY[n.agent].job}${got ? `\n\n<work>\nFrom the steps before:\n${got}\n</work>` : ''}`); s.step = x.id; put(); s.out = (await x.done).text; }
        else if (n.type === 'make') { s.job = line.start(`${n.task}\n${got}`.trim().slice(0, 3000)); put(); s.out = await waitJob(s.job); }
        else if (n.type === 'remember') { if (got) remember(db, { area: 'Notes', title: n.task || w.name, text: got, source: 'workflow' }); s.out = got; }
        else if (n.type === 'wait') { s.state = 'you'; s.out = got; put(); return; }
        s.state = 'done';
      } catch (e) { s.state = 'failed'; s.error = e.message; } put();
    };
    for (;;) { if (closed) return; const next = w.nodes.filter(n => !d[n.id] && parents(n.id).every(p => d[p]?.state === 'done')); if (!next.length) break; await Promise.all(next.map(one)); }
    if (closed) return; const l = Object.values(d), bad = l.find(x => x.state === 'failed'), ask = l.some(x => x.state === 'you');
    db.update('runs', runId, { state: bad ? 'failed' : ask ? 'you' : 'done', error: bad?.error ?? null, ended: ask && !bad ? null : now() }); emit('run', { id: runId });
  }
  const launch = id => { flow(id); if (db.get("SELECT 1 x FROM runs WHERE workflow=? AND state IN ('working','you')", id)) fail(409, 'This workflow is already running.'); const run = db.insert('runs', { workflow: id, state: 'working', data: '{}', started: now() }); go(run).catch(e => console.error('Workflow:', e.message)); return { run }; };

  /* ---- creators, from YouTube's own public service ---- */
  async function yt(path, q) {
    const key = ytKey(); if (!key) throw new Stop('key', 'Add a free YouTube key in Connections first.');
    let r; try { r = await get(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(q)}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20e3) }); } catch { throw new Stop('offline', 'Could not reach YouTube.'); }
    const v = await r.json().catch(() => ({})); if (!r.ok) throw new Stop('youtube', r.status === 403 && /quota/i.test(v.error?.message ?? '') ? "YouTube's free limit for today is used up." : r.status === 400 || r.status === 403 ? 'YouTube did not accept the key. Check that "YouTube Data API v3" is turned on for it.' : `YouTube returned an error (${r.status}).`); return v;
  }
  const n = v => v == null ? null : Number(v);
  async function pull(c) {
    const ids = (await yt('playlistItems', { part: 'contentDetails', playlistId: c.uploads, maxResults: 50 })).items?.map(i => i.contentDetails.videoId) ?? []; if (!ids.length) return;
    for (const v of (await yt('videos', { part: 'snippet,statistics', id: ids.join() })).items ?? []) db.run('INSERT INTO videos (id,creator,title,published,views,likes,comments,at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,views=excluded.views,likes=excluded.likes,comments=excluded.comments,at=excluded.at', v.id, c.id, clean(v.snippet.title, 200), v.snippet.publishedAt, n(v.statistics?.viewCount), n(v.statistics?.likeCount), n(v.statistics?.commentCount), now());
  }
  async function track(handle, platform = 'youtube') {
    if (platform === 'instagram') { const u = /(?:instagram\.com\/)?@?([\w.]{1,30})\/?(?:\?.*)?$/.exec(String(handle).trim())?.[1]; if (!u) fail(400, 'Write the Instagram name, like @name.'); const c = await meta.creator(u); db.run("INSERT INTO creators (id,handle,name,followers,uploads,at,platform) VALUES (?,?,?,?,'',?,'instagram') ON CONFLICT(id) DO UPDATE SET handle=excluded.handle,name=excluded.name,followers=excluded.followers,error=NULL,at=excluded.at", c.id, c.handle, c.name, c.followers, now()); for (const v of c.videos) db.run('INSERT INTO videos (id,creator,title,published,views,likes,comments,at,url) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,views=excluded.views,likes=excluded.likes,comments=excluded.comments,at=excluded.at,url=excluded.url', v.id, c.id, v.title, v.published, v.views, v.likes, v.comments, now(), v.url); emit('creators'); return { id: c.id }; }
    const h = /(?:youtube\.com\/)?@?([\w.-]{3,40})\/?$/.exec(String(handle).trim())?.[1]; if (!h) fail(400, 'Write the YouTube name, like @name.');
    const c = (await yt('channels', { part: 'snippet,statistics,contentDetails', forHandle: '@' + h })).items?.[0]; if (!c) fail(404, `YouTube has no channel called @${h}.`);
    const row = { id: c.id, uploads: c.contentDetails.relatedPlaylists.uploads };
    db.run('INSERT INTO creators (id,handle,name,followers,uploads,at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,followers=excluded.followers,uploads=excluded.uploads,error=NULL,at=excluded.at', c.id, '@' + h, clean(c.snippet.title, 100), c.statistics?.hiddenSubscriberCount ? null : n(c.statistics?.subscriberCount), row.uploads, now()); await pull(row); emit('creators'); return { id: c.id };
  }
  async function refresh() { for (const c of db.all('SELECT * FROM creators')) try { await track(c.handle, c.platform); } catch (e) { db.update('creators', c.id, { error: e.message }); } emit('creators'); }
  /** Each video against the middle video of its own channel, once ten are known. */
  function breakouts() {
    const out = []; for (const [id, l] of Map.groupBy(db.all('SELECT * FROM videos WHERE views IS NOT NULL'), v => v.creator)) { const mid = median(l.map(v => v.views)); for (const v of l) out.push({ ...v, url: v.url || (v.id.startsWith('ig-') ? '' : `https://www.youtube.com/watch?v=${v.id}`), times: l.length >= 10 && mid ? v.views / mid : null }); }
    return out.sort((a, b) => (b.times ?? 0) - (a.times ?? 0));
  }

  /** Everything the agency knows, by area. Each item is a real row, never an example. */
  function brainMap() {
    const b = db.setting('brand', {}), NAME = { name: 'Name', site: 'Website', what: 'What you do', audience: 'Audience', voice: 'Voice', competitors: 'Competitors', facts: 'Facts', never: 'Never say' }, items = [];
    const add = (area, id, title, text, at, more = {}) => items.push({ area, id, title, text: String(text ?? '').slice(0, 600), at, ...more });
    for (const [k, t] of Object.entries(NAME)) if (b[k]?.trim()) add('Brand', 'brand-' + k, t, b[k], null);
    for (const l of db.setting('lessons', [])) add('Lessons', 'lesson-' + l.at, l.text, '', l.at);
    for (const m of db.all('SELECT * FROM memory ORDER BY id DESC LIMIT 400')) add(m.area, 'm' + m.id, m.title, m.text, m.at, { url: m.url, source: m.source, used: m.used, memory: m.id });
    for (const p of db.all("SELECT id,title,state,created FROM posts WHERE state!='rejected' ORDER BY id DESC LIMIT 60")) add('Posts', 'p' + p.id, p.title, p.state, p.created, { post: p.id });
    for (const r of ranked(db.all('SELECT * FROM results')).slice(0, 40)) add('Results', 'r' + r.id, r.title, `${r.views} views${r.times ? `, ${r.times.toFixed(1)} times usual` : ''}`, r.published, { url: r.url });
    for (const c of db.all('SELECT * FROM creators')) add('Creators', 'c' + c.id, c.name, c.handle, c.at);
    return { areas: AREAS, items };
  }

  const view = () => ({
    projects: db.all('SELECT * FROM projects ORDER BY updated DESC LIMIT 60').map(p => ({ ...p, thinking: active.has(p.id), last: db.get('SELECT who,text FROM messages WHERE project=? ORDER BY id DESC LIMIT 1', p.id), tasks: db.all('SELECT * FROM ptasks WHERE project=? ORDER BY id', p.id).map(t => ({ ...t, state: outcome(t).state })) })),
    workflows: db.all('SELECT * FROM workflows ORDER BY id').map(w => ({ ...w, data: undefined, ...JSON.parse(w.data), days: JSON.parse(w.days), active: !!w.active, run: (r => r && { ...r, data: JSON.parse(r.data) })(db.get('SELECT * FROM runs WHERE workflow=? ORDER BY id DESC LIMIT 1', w.id)) })),
    deals: db.all('SELECT * FROM deals ORDER BY updated DESC'), money: db.all('SELECT * FROM money ORDER BY date DESC, id DESC LIMIT 1000'), stages: STAGES,
    claude: db.all('SELECT day, SUM(usd) usd FROM spend GROUP BY day ORDER BY day DESC LIMIT 400'), creators: db.all('SELECT * FROM creators ORDER BY name'), memories: db.get('SELECT COUNT(*) n FROM memory').n,
    daily: db.all("SELECT started, agent, state FROM steps WHERE started>? ORDER BY id", new Date(Date.now() - 15 * 864e5).toISOString()), totals: db.get("SELECT COUNT(*) runs, SUM(state='done') done, SUM(state='failed') failed FROM steps WHERE state!='working'"),
    recent: Object.fromEntries(AGENTS.map(a => [a.id, db.all("SELECT state FROM steps WHERE agent=? AND state!='working' ORDER BY id DESC LIMIT 40", a.id).map(s => s.state === 'done' ? 1 : 0).reverse()])),
  });
  const amount = v => { const x = Math.round(Number(v) * 100) / 100; if (!(x >= 0 && x < 1e12)) fail(400, 'Write the amount as a number.'); return x; };
  const api = {
    'GET /api/brain': brainMap, 'GET /api/breakouts': () => ({ creators: db.all('SELECT * FROM creators ORDER BY name'), videos: breakouts().slice(0, 1500) }),
    'GET /api/projects/:id': id => ({ messages: db.all('SELECT * FROM messages WHERE project=? ORDER BY id', id), tasks: db.all('SELECT * FROM ptasks WHERE project=? ORDER BY id', id).map(t => ({ ...t, ...outcome(t) })) }),
    'POST /api/wizard': (_, b) => talk(+b.project || null, b.text),
    'POST /api/projects/:id': (id, b) => { if (!db.get('SELECT 1 x FROM projects WHERE id=?', id)) fail(404, 'That project is gone.'); if (['active', 'done', 'gone'].includes(b.state)) db.update('projects', id, { state: b.state, updated: now() }); emit('project', { id }); },
    'POST /api/brain': (_, b) => { const t = clean(b.text, 4000).trim(); if (!t) fail(400, 'Write or paste something first.'); const id = remember(db, { area: b.area, title: clean(b.title, 140).trim() || t.split('\n')[0].slice(0, 90), text: t, url: b.url, source: 'you' }); emit('brain'); return { id }; },
    'POST /api/memory/:id/forget': id => { db.run('DELETE FROM memory WHERE id=?', id); emit('brain'); },
    'POST /api/workflows': (_, b) => ({ id: db.insert('workflows', { name: clean(b.name, 80).trim() || 'New workflow', data: JSON.stringify(cleanFlow(b.nodes ? b : { nodes: [{ id: 'start', type: 'start', x: 60, y: 160 }], edges: [] })), created: now() }) }),
    'POST /api/workflows/:id': (id, b) => { flow(id); const u = {}; if (b.nodes) { if (db.get("SELECT 1 x FROM runs WHERE workflow=? AND state='working'", id)) fail(409, 'Wait until this run is finished before you change it.'); u.data = JSON.stringify(cleanFlow(b)); db.run("UPDATE runs SET state='stopped', ended=? WHERE workflow=? AND state='you'", now(), id); } if (b.name) u.name = clean(b.name, 80); if (typeof b.active === 'boolean') { u.active = b.active ? 1 : 0; if (b.active) db.save('wf' + id, today()); } if (/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time ?? '')) u.time = b.time; if (Array.isArray(b.days)) u.days = JSON.stringify(b.days.filter(x => Number.isInteger(x) && x >= 0 && x < 7)); if (Object.keys(u).length) db.update('workflows', id, u); emit('run', {}); },
    'POST /api/workflows/:id/run': id => launch(id),
    'POST /api/workflows/:id/yes': (id, b) => { const r = db.get("SELECT * FROM runs WHERE workflow=? AND state='you' ORDER BY id DESC LIMIT 1", id) ?? fail(409, 'Nothing is waiting here.'), d = JSON.parse(r.data), s = d[b.node]; if (s?.state !== 'you') fail(409, 'This step is not waiting.'); if (b.ok) { s.state = 'done'; db.update('runs', r.id, { data: JSON.stringify(d) }); go(r.id).catch(e => console.error('Workflow:', e.message)); } else { s.state = 'failed'; s.error = 'You said no.'; db.update('runs', r.id, { data: JSON.stringify(d), state: 'stopped', ended: now() }); emit('run', {}); } },
    'POST /api/workflows/:id/delete': id => { if (db.get("SELECT 1 x FROM runs WHERE workflow=? AND state='working'", id)) fail(409, 'Wait until this run is finished.'); db.run('DELETE FROM runs WHERE workflow=?', id); db.run('DELETE FROM workflows WHERE id=?', id); emit('run', {}); },
    'POST /api/creators': (_, b) => track(b.handle, b.platform === 'instagram' ? 'instagram' : 'youtube'), 'POST /api/creators/:id/forget': id => { db.run('DELETE FROM videos WHERE creator=?', id); db.run('DELETE FROM creators WHERE id=?', id); emit('creators'); },
    'POST /api/deals': (_, b) => { const name = clean(b.name, 120).trim(); if (!name) fail(400, 'Give the deal a name.'); const row = { name, contact: clean(b.contact, 160), value: amount(b.value || 0), stage: STAGES.includes(b.stage) ? b.stage : 'lead', country: /^[A-Z]{2}$/.test(b.country ?? '') ? b.country : '', note: clean(b.note, 2000), source: clean(b.source, 120).trim(), updated: now() }; const old = b.id && db.get('SELECT stage FROM deals WHERE id=?', +b.id); if (b.id && !old) fail(404, 'That deal is gone.'); const id = b.id ? (db.update('deals', +b.id, row), +b.id) : db.insert('deals', { ...row, created: now() }); if (old?.stage !== row.stage) db.insert('moves', { deal: id, stage: row.stage, at: now() }); emit('deals'); return { id }; },
    'POST /api/deals/:id': (id, b) => { if (STAGES.includes(b.stage) && db.get('SELECT stage FROM deals WHERE id=?', id)?.stage !== b.stage) { db.update('deals', id, { stage: b.stage, updated: now() }); db.insert('moves', { deal: id, stage: b.stage, at: now() }); } if (b.gone) { db.run('DELETE FROM moves WHERE deal=?', id); db.run('DELETE FROM deals WHERE id=?', id); } emit('deals'); },
    'POST /api/money': (_, b) => { if (!/^\d{4}-\d\d-\d\d$/.test(b.date ?? '')) fail(400, 'Choose a date.'); const label = clean(b.label, 120).trim(); if (!label) fail(400, 'Say what it was for.'); const a = amount(b.amount); if (!a) fail(400, 'Write the amount.'); db.insert('money', { date: b.date, kind: b.kind === 'in' ? 'in' : 'out', amount: a, label, category: clean(b.category, 60) }); emit('deals'); },
    'POST /api/money/:id/delete': id => { db.run('DELETE FROM money WHERE id=?', id); emit('deals'); },
  };
  return {
    view, api, refresh,
    async tick(d = new Date()) { const day = today(d), t = d.toTimeString().slice(0, 5); for (const w of db.all('SELECT * FROM workflows WHERE active=1')) if (t >= w.time && JSON.parse(w.days).includes(d.getDay()) && db.setting('wf' + w.id) !== day) { db.save('wf' + w.id, day); try { launch(w.id); } catch { /* the last run is still open */ } } if (!practice && (ytKey() || meta.on()) && t >= '08:00' && db.setting('ytDay') !== day) { db.save('ytDay', day); await refresh(); } },
    resume() { db.run("UPDATE runs SET state='stopped', error='The app was closed while this was running.', ended=? WHERE state='working'", now()); },
    close() { closed = true; },
  };
}
