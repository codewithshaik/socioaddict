import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { createApp } from '../server/app.js';
import { makePractice } from '../server/practice.js';
import { makeClaude, cost, readBlock, readJson } from '../server/claude.js';
import { openDb } from '../server/db.js';
import { digest, blockers, contentDigest } from '../server/gate.js';
import { ranked } from '../server/monitor.js';

const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('waited too long'); await new Promise(r => setTimeout(r, 25)); } };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function boot(t, opt = {}) {
  const dir = opt.dir ?? mkdtempSync(join(tmpdir(), 'agency-')), app = createApp({ dir, brain: makePractice(0), timers: false, ...opt }); await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`; let open = true; const close = async () => { if (open) { open = false; await app.close(); } }; t.after(close);
  const call = async (path, body, h = {}) => { const r = await fetch(base + path, body === undefined ? { headers: h } : { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...h }, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; };
  return { app, base, call, dir, close };
}
/* A stand-in Zernio that remembers what it was asked. */
function fakeZernio() {
  const log = [], posts = new Map(), keys = new Map(), ok = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } }); const f = { log, state: 'published', down: 0 };
  f.fetch = async (u, o = {}) => { const url = new URL(u), p = url.pathname.replace('/v2', ''); log.push({ m: o.method, p, q: url.searchParams, body: typeof o.body === 'string' ? JSON.parse(o.body) : null, h: o.headers });
    if (p === '/accounts') return ok({ data: [{ id: 'ig1', platform: 'instagram', username: 'one', status: 'connected' }, { id: 'yt1', platform: 'youtube', username: 'two', status: 'connected' }, { id: 'ig2', platform: 'instagram', username: 'three', status: 'connected' }], pagination: { nextCursor: null } });
    if (p === '/media/uploads') return ok({ id: 'u1', uploadUrl: 'https://store.example/put', url: 'https://cdn.example/a.png' }, 201); if (url.host === 'store.example') return new Response('', { status: 200 }); if (p.endsWith('/complete')) return ok({ id: 'u1', url: 'https://cdn.example/a.png', status: 'completed' });
    if (p === '/posts' && o.method === 'POST') { if (f.down-- > 0) return ok({ error: { message: 'down' } }, 503); const k = o.headers['idempotency-key']; if (!keys.has(k)) { keys.set(k, 'z' + (posts.size + 1)); posts.set(keys.get(k), JSON.parse(o.body)); } return ok({ data: { id: keys.get(k) } }, 202); }
    if (p.startsWith('/posts/')) return ok({ data: { id: p.slice(7), platforms: posts.get(p.slice(7)).platforms.map(x => ({ ...x, status: f.state, platformPostUrl: 'https://instagram.com/p/x' })) } });
    if (p === '/metrics/accounts') return ok({ data: [{ accountId: 'ig1', date: '2026-12-20', metrics: { followers: 120, views: 900, reach: null, likes: 10, comments: null, shares: 2, saves: 1 } }, { accountId: 'yt1', date: '2026-12-20', metrics: { followers: null, views: null } }], pagination: {} });
    if (p === '/metrics/posts') return ok({ data: [100, 300, 200].map((v, i) => ({ accountId: 'ig1', platformPostId: 'p' + i, platformPostUrl: 'https://instagram.com/p/' + i, metrics: { views: v }, post: { content: 'Post ' + i } })) }); if (p === '/metrics/insights') return ok({ data: [{ breakdown: 'age', dimension: '25-34', metrics: { followers: 60 } }] }); return ok({ error: { message: 'no' } }, 404); };
  f.posts = posts; return f;
}
const makePost = async a => { await a.call('/api/jobs', { brief: 'x' }); return until(async () => { const s = (await a.call('/api/state')).body; return s.jobs[0].state === 'done' && s.posts[0]; }); };

test('one job passes every department and ends on the desk, not published', async t => {
  const a = await boot(t), p = await makePost(a), s = (await a.call('/api/state')).body;
  assert.deepEqual(new Set(s.steps.map(x => x.agent)), new Set(['trend-scout', 'breakout-analyst', 'audience-analyst', 'strategist', 'copywriter', 'visual-designer', 'video-scriptwriter', 'clip-producer', 'video-editor', 'fact-checker', 'compliance-reviewer']));
  assert.equal(p.state, 'desk'); assert.equal(p.review.pass, true); assert.deepEqual(p.blockers, ['It has no finished image or video file yet.']); assert.ok(s.steps.find(x => x.agent === 'trend-scout').trail[0].sites.length); assert.ok(s.ideas.length >= 3); assert.equal(s.asks['audience-analyst'].length > 5, true);
});
test('a stopped job carries on and does not redo finished steps', async t => {
  let calls = {}, broken = true; const p = makePractice(0), brain = { ...p, ask: o => { calls[o.key] = (calls[o.key] ?? 0) + 1; if (o.key === 'script' && broken) throw Object.assign(new Error('x'), { code: 'offline' }); return p.ask(o); } };
  const a = await boot(t, { brain }); await a.call('/api/jobs', { brief: '' }); await until(async () => (await a.call('/api/state')).body.jobs[0].state === 'failed'); broken = false; await a.call('/api/jobs/1/again', {}); await until(async () => (await a.call('/api/state')).body.jobs[0].state === 'done'); assert.equal(calls.plan, 1); assert.equal(calls.script, 2);
});
test('closing the app mid-job and opening it again finishes the job', async t => {
  const a = await boot(t, { brain: makePractice(0.2) }); await a.call('/api/jobs', { brief: '' }); await until(async () => (await a.call('/api/state')).body.steps.some(s => s.agent === 'strategist')); await a.close();
  const b = await boot(t, { dir: a.dir }); b.app.resume(); const s = await until(async () => { const s = (await b.call('/api/state')).body; return s.jobs[0].state === 'done' && s; }); assert.equal(s.posts.length, 1); assert.equal(s.steps.filter(x => x.agent === 'trend-scout').length, 1);
});
test('failed facts are fixed once, then shown to the owner', async t => {
  const p = makePractice(0), brain = { ...p, ask: async o => o.agent === 'fact-checker' ? { text: JSON.stringify({ claims: [{ text: 'No proof', source: '', ok: true }] }), trail: [], usd: 0, tokens: 0 } : p.ask(o) }, a = await boot(t, { brain }), post = await makePost(a), s = (await a.call('/api/state')).body;
  assert.equal(s.steps.filter(x => x.agent === 'fact-checker').length, 2); assert.equal(s.steps.filter(x => x.key === 'copyfix').length, 1); assert.ok(post.blockers.includes('Unproven claim: No proof')); assert.equal((await a.call(`/api/posts/${post.id}/approve`, { accounts: [] })).status, 409);
});
test('approval posts once to the chosen accounts, and live means the platform said so', async t => {
  const z = fakeZernio(), a = await boot(t, { zernioFetch: z.fetch }); assert.equal((await a.call('/api/keys', { zernio: 'z'.repeat(24) })).status, 200); const p = await makePost(a), u = `/api/posts/${p.id}`;
  assert.equal((await a.call(u + '/file', PNG, { 'content-type': 'image/png', 'x-made-by-app': '1', 'x-label': 'image' })).status, 200);
  assert.equal((await a.call(u + '/approve', { accounts: ['yt1'] })).status, 409, 'YouTube needs a video'); assert.equal(z.posts.size, 0);
  z.down = 5; await a.call(u + '/approve', { accounts: ['ig1', 'ig2'] }); const get = async () => (await a.call('/api/state')).body.posts[0]; await until(async () => (await get()).state === 'problem', 15000); assert.equal(z.posts.size, 0); z.down = 0; await a.call(u + '/retry', {}); await until(async () => (await get()).state === 'sent');
  assert.equal(z.posts.size, 1); const sent = [...z.posts.values()][0]; assert.deepEqual(sent.platforms.map(x => x.accountId), ['ig1', 'ig2']); assert.equal(sent.platforms[0].customContent, p.captions.instagram);
  assert.equal((await a.call(u + '/approve', { accounts: ['ig1'] })).status, 409); assert.equal((await a.call(u + '/edit', { captions: { instagram: 'new' } })).status, 409); assert.equal((await a.call(u + '/retry', {})).status, 409);
  z.state = 'processing'; await a.app.pub.follow(); assert.equal((await get()).state, 'sent'); z.state = 'published'; await a.app.pub.follow(); const live = await get(); assert.equal(live.state, 'published'); assert.equal(live.sends[0].url, 'https://instagram.com/p/x'); assert.equal(z.posts.size, 1);
});
test('an edit after the review needs a new review and a new approval', async t => {
  const a = await boot(t), p = await makePost(a), u = `/api/posts/${p.id}`; await a.call(u + '/file', PNG, { 'content-type': 'image/png', 'x-made-by-app': '1', 'x-label': 'image' }); await a.call(u + '/approve', { accounts: [] }); const get = async () => (await a.call('/api/state')).body.posts[0]; assert.equal((await get()).approved, true);
  await a.call(u + '/edit', { captions: { instagram: 'We made $9000' } }); let q = await get(); assert.equal(q.approved, false); assert.ok(q.blockers.some(b => /changed after the review/.test(b))); assert.equal(q.media.length, 0); await a.call(u + '/check', {}); q = await until(async () => { const x = await get(); return x.state === 'desk' && !x.blockers.some(b => /changed/.test(b)) && x; }); assert.equal(q.captions.instagram, 'We made $9000');
});
test('your own file needs your rights confirmed, and a fake file is refused', async t => {
  const a = await boot(t), p = await makePost(a), u = `/api/posts/${p.id}`; assert.equal((await a.call(u + '/file', Buffer.from('<html>'), { 'content-type': 'image/png' })).status, 415); await a.call(u + '/file', PNG, { 'content-type': 'image/png', 'x-name': 'mine.png' });
  const get = async () => (await a.call('/api/state')).body.posts[0]; assert.ok((await get()).blockers.includes('Confirm that you may use the file you added.')); 
});
test('practice posts can never go out', async t => { const a = await boot(t, { practice: true, speed: 0 }), p = await makePost(a); assert.ok(p.blockers[0].startsWith('This is a practice post')); assert.equal((await a.call(`/api/posts/${p.id}/approve`, { accounts: [] })).status, 409); assert.equal((await a.call('/api/keys', { claude: 'sk-ant-' + 'a'.repeat(30) })).status, 409); });
test('daily check stores real numbers and leaves missing ones missing', async t => {
  const z = fakeZernio(), a = await boot(t, { zernioFetch: z.fetch }); await a.call('/api/keys', { zernio: 'z'.repeat(24) }); const r = (await a.call('/api/results')).body; assert.equal(r.days.length, 1); assert.equal(r.days[0].reach, null); assert.equal(r.days[0].engagement, 13); assert.equal(r.posts[0].times, 1.5); assert.equal(r.audience[0].label, '25-34');
});
test('other sites cannot reach the app, and keys are never shown', async t => {
  const a = await boot(t), port = a.app.server.address().port; assert.equal((await a.call('/api/jobs', { brief: '' }, { origin: 'https://evil.example' })).status, 403);
  const st = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/state', headers: { host: 'evil.example' } }, x => { x.resume(); r(x.statusCode); })); assert.equal(st, 403); const raw = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/..%2fpackage.json' }, x => { x.resume(); r(x.statusCode); })); assert.equal(raw, 404);
  const k = 'sk-ant-' + 'b'.repeat(30); await a.call('/api/keys', { claude: k }); assert.equal((statSync(join(a.dir, 'keys.json')).mode & 0o777), 0o600); assert.ok(readFileSync(join(a.dir, 'keys.json'), 'utf8').includes(k)); assert.ok(!JSON.stringify((await a.call('/api/state')).body).includes(k));
});
test('with a password set, nothing opens without it', async t => { const a = await boot(t, { password: 'long-enough-password' }); assert.equal((await a.call('/api/state')).status, 401); assert.equal((await a.call('/api/login', { password: 'no' })).status, 401); const c = (await a.call('/api/login', { password: 'long-enough-password' })).headers.get('set-cookie').split(';')[0]; assert.equal((await a.call('/api/state', undefined, { cookie: c })).status, 200); assert.equal((await a.call('/api/state', undefined, { cookie: 'agency=9999999999999.00' })).status, 401); });
test('the budget stops new work before it is spent, and every call is counted', async () => {
  const db = openDb(':memory:'); let sent = 0; const usage = { input_tokens: 1000, output_tokens: 1000, server_tool_use: { web_search_requests: 2 } }, client = { beta: { messages: { stream: o => { sent++; const h = {}; return { on(k, f) { h[k] = f; return this; }, async finalMessage() { h.contentBlock({ type: 'server_tool_use', id: 'a', name: 'web_search', input: { query: 'q' } }); h.contentBlock({ type: 'web_search_tool_result', tool_use_id: 'a', content: [{ url: 'https://a.example', title: 'A' }] }); if (sent === 1) return { stop_reason: 'pause_turn', content: [{ type: 'text', text: '' }], usage, container: { id: 'c1' } }; assert.equal(o.container, 'c1'); assert.equal(o.messages.length, 2); h.text('hello'); return { stop_reason: 'end_turn', content: [], usage }; } }; } } } };
  const c = makeClaude({ db, key: () => '', client }), r = await c.ask({ agent: 'x', system: 's', prompt: 'p', web: 3 }); assert.equal(r.text, 'hello'); assert.equal(sent, 2); assert.ok(Math.abs(c.spent() - 2 * cost(usage, 'claude-opus-5-6')) < 1e-9); assert.equal(c.held(), 0);
  db.save('cap', 0.1); await assert.rejects(c.ask({ agent: 'x', system: '', prompt: '' }), { code: 'budget' }); assert.equal(sent, 2);
});
test('small parts', () => { const p = { captions: { x: 'a' }, media: [{ file: 'f' }] }; assert.equal(digest(p), digest({ ...p, media: [{ file: 'f', remote: 'https://x' }] })); assert.notEqual(digest(p), digest({ ...p, captions: { x: 'b' } })); assert.deepEqual(readJson('Here: ```json\n{"a":1}\n```'), { a: 1 }); assert.equal(readJson('nope'), null); assert.equal(ranked([{ account: 'a', views: 5 }, { account: 'a', views: 9 }])[0].times, null); const tr = [{ id: 1, sites: [] }]; readBlock({ type: 'web_search_tool_result', tool_use_id: 1, content: { error_code: 'max_uses_exceeded' } }, tr); assert.equal(tr[0].error, 'max_uses_exceeded'); });
test('the daily run starts once, with the planned idea', async t => { const a = await boot(t); const d = new Date(); d.setHours(10, 0, 0); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; await a.call('/api/ideas', { title: 'Planned one', day }); await a.app.tick(d); assert.equal((await a.call('/api/state')).body.jobs.length, 0); a.app.db.save('auto', { on: true, time: '09:00' }); await a.app.tick(d); await a.app.tick(d); const s = (await a.call('/api/state')).body; assert.equal(s.jobs.length, 1); assert.match(s.jobs[0].brief, /Planned one/); });
