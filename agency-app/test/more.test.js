import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { makePractice } from '../server/practice.js';
import { cleanFlow, recall, remember } from '../server/more.js';
import { openDb } from '../server/db.js';
import { blockers } from '../server/gate.js';
const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('waited too long'); await new Promise(r => setTimeout(r, 25)); } };
async function boot(t, opt = {}) {
  const app = createApp({ dir: mkdtempSync(join(tmpdir(), 'agency-')), brain: makePractice(0), timers: false, ...opt }); await new Promise(r => app.server.listen(0, '127.0.0.1', r)); t.after(() => app.close()); const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (p, b) => { const r = await fetch(base + '/api' + p, b === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }; return { app, call, state: async () => (await call('/state')).body };
}
test('the Wizard hands out tasks, waits for them and then answers', async t => {
  const a = await boot(t, { brain: makePractice(0.1) }), { body: { id } } = await a.call('/wizard', { text: 'What should we do this week?' }); assert.equal((await a.call('/wizard', { project: id, text: 'again' })).status, 409);
  const p = await until(async () => { const p = (await a.call('/projects/' + id)).body; return p.messages.length === 3 && p; }); assert.deepEqual(p.messages.map(m => m.who), ['you', 'wizard', 'wizard']); assert.deepEqual(p.tasks.map(t => [t.agent, t.state]), [['trend-scout', 'done'], ['strategist', 'done'], ['copywriter', 'done']]); assert.equal((await a.state()).projects[0].tasks.length, 3); assert.equal((await a.state()).posts.length, 0);
});
test('a Wizard post ends on the desk, never published', async t => { const a = await boot(t), { body: { id } } = await a.call('/wizard', { text: 'Make a video about captions' }); await until(async () => (await a.state()).posts[0]?.state === 'desk'); const j = (await a.call('/projects/' + id)).body.tasks.find(t => t.job); assert.equal(j.agent, 'orchestrator'); assert.equal((await a.state()).posts[0].sends.length, 0); });
test('every agent reads the brain, owner notes first, and unseen pages are not saved', async t => {
  const db = openDb(':memory:'); remember(db, { area: 'Research', title: 'Bakery trends', text: 'bread', url: 'https://a.com', source: 'trend-scout' }); remember(db, { area: 'Clients', title: 'Bakery client', text: 'Closes on Mondays', source: 'you' }); const r = recall(db, 'post for the bakery'); assert.ok(r.indexOf('Mondays') < r.indexOf('trends')); assert.match(r, /found by an agent, check before use/); assert.equal(recall(db, 'zebra'), recall(db, 'zebra')); db.close();
  const seen = [], p = makePractice(0), a = await boot(t, { brain: { ...p, ask: async o => { seen.push(o.prompt); const r = await p.ask(o); if (o.agent === 'trend-scout') r.text = r.text.replace('example.com/trend-1', 'nowhere.com/x'); return r; } } }); await a.call('/brain', { text: 'Our captions are always in English', area: 'Clients' }); await a.call('/jobs', { brief: 'captions' }); await until(async () => (await a.state()).jobs[0].state === 'done');
  assert.ok(seen.every(x => x.includes('always in English'))); const b = (await a.call('/brain')).body.items; assert.ok(b.some(i => i.area === 'Research')); assert.ok(!b.some(i => i.url?.includes('nowhere.com')));
});
test('a workflow runs in order, waits for the owner and finishes', async t => {
  const a = await boot(t), w = (await a.state()).workflows.find(w => w.name === 'Find new clients'); await a.call(`/workflows/${w.id}/run`, {}); const run = async () => (await a.state()).workflows.find(x => x.id === w.id).run; let r = await until(async () => { const r = await run(); return r.state === 'you' && r; }); assert.equal(r.data.d, undefined); assert.equal((await a.call(`/workflows/${w.id}/run`, {})).status, 409);
  await a.call(`/workflows/${w.id}/yes`, { node: 'c', ok: true }); r = await until(async () => { const r = await run(); return r.state === 'done' && r; }); assert.equal(r.data.d.state, 'done');
});
test('a circle is refused, and a planned workflow starts once a day', async t => {
  const N = (id, type = 'agent') => ({ id, type, agent: 'copywriter' }); assert.throws(() => cleanFlow({ nodes: [N('a', 'start'), N('b'), N('c')], edges: [['a', 'b'], ['b', 'c'], ['c', 'b']] }), /circle/); assert.equal(cleanFlow({ nodes: [N('a', 'start'), { ...N('b'), agent: 'publisher' }], edges: [['a', 'b'], ['a', 'b'], ['a', 'x']] }).edges.length, 1); assert.equal(cleanFlow({ nodes: [N('a', 'start'), { ...N('b'), agent: 'publisher' }], edges: [] }).nodes[1].agent, null);
  const a = await boot(t), w = (await a.state()).workflows[1]; await a.call('/workflows/' + w.id, { active: true, time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }); const d = new Date(Date.now() + 864e5); d.setHours(10); await a.app.more.tick(d); await until(async () => (await a.state()).workflows[1].run?.state === 'done'); await a.app.more.tick(d); assert.equal(a.app.db.get('SELECT COUNT(*) n FROM runs').n, 1);
});
test('creators: real counts, judged against their own usual, and the key stays out of the address', async t => {
  const calls = [], J = v => new Response(JSON.stringify(v)), ytFetch = async (u, o) => { calls.push([u, o.headers]); if (u.includes('/channels')) return J({ items: [{ id: 'UC1', snippet: { title: 'Chan' }, statistics: { subscriberCount: '500' }, contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] }); if (u.includes('/playlistItems')) return J({ items: Array.from({ length: 10 }, (_, i) => ({ contentDetails: { videoId: 'v' + i } })) }); return J({ items: Array.from({ length: 10 }, (_, i) => ({ id: 'v' + i, snippet: { title: 'V' + i, publishedAt: '2026-12-01T00:00:00Z' }, statistics: i === 9 ? { viewCount: '1000' } : { viewCount: '100' } })) }); };
  const a = await boot(t, { ytFetch }); assert.equal((await a.call('/creators', { handle: '@chan' })).status, 409); const key = 'AIza' + 'x'.repeat(35); await a.call('/keys', { youtube: key }); await a.call('/creators', { handle: 'https://youtube.com/@chan' }); const b = (await a.call('/breakouts')).body; assert.equal(b.videos[0].times, 10); assert.equal(b.videos[0].likes, null); assert.ok(calls.every(([u, h]) => !u.includes('AIza') && h['x-goog-api-key'] === key)); assert.ok(!JSON.stringify(await a.state()).includes(key));
});
test('deals and money are only what the owner wrote, and footage needs rights', async t => {
  const a = await boot(t); let s = await a.state(); assert.equal(s.deals.length + s.money.length + s.creators.length + s.accounts.length, 0, 'the real app starts with no numbers'); await a.call('/deals', { name: 'A', value: '1200', stage: 'offer', country: 'IN' }); assert.equal((await a.call('/money', { date: '2026-12-01', kind: 'in', amount: 'x', label: 'y' })).status, 400); s = await a.state(); await a.call('/deals/' + s.deals[0].id, { stage: 'won' }); assert.equal((await a.state()).deals[0].stage, 'won');
  assert.ok(blockers({ captions: { x: 'a' }, clips: { H1: {} } }).some(b => b.includes('may use'))); assert.ok((await boot(t, { practice: true, speed: 0 }).then(p => p.state())).deals.every(d => d.name.startsWith('Sample')));
});
