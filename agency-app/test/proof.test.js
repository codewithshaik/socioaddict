import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { makePractice } from '../server/practice.js';
import { makeClaude, Stop } from '../server/claude.js';
import { TESTS } from '../server/proof.js';
import { AGENTS, CODE_ONLY } from '../server/agents.js';

const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('waited too long'); await new Promise(r => setTimeout(r, 25)); } };
async function boot(t, opt = {}) {
  const app = createApp({ dir: mkdtempSync(join(tmpdir(), 'agency-')), brain: makePractice(0), timers: false, findBrowser: () => null, ...opt }); await new Promise(r => app.server.listen(0, '127.0.0.1', r)); t.after(() => app.close()); const u = `http://127.0.0.1:${app.server.address().port}`;
  const get = p => fetch(u + '/api' + p).then(r => r.json()), post = (p, b = {}) => fetch(u + '/api' + p, { method: 'POST', headers: { origin: u, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  return { app, db: app.db, get, post, all: async () => { await post('/proof'); return until(async () => { const v = await get('/proof'); return v.run && !v.run.on && v; }); } };
}
/* Looks like Claude to the app, so the receipt path is tried. The words come from the practice answers. */
const receipts = (change = v => v) => { const p = makePractice(0); let n = 0; return { ...p, by: 'claude', ask: async o => { const r = await p.ask(o); return { ...r, text: change(r.text, o), usd: .01, ids: ['msg_test' + ++n], model: 'claude-opus-5-6' }; } }; };

test('there is a test with a known answer for every built-in agent that uses Claude', () => { for (const a of AGENTS) if (!CODE_ONLY.has(a.id) && !a.own) assert.ok(TESTS[a.id]?.grade, a.id); });
test('practice answers never count as proof, even when every check passes', async t => {
  const a = await boot(t, { practice: true, brain: undefined, speed: 0 }), v = await a.all(); assert.equal(v.run.done, 15); assert.equal(v.proven, 0); assert.deepEqual([...new Set(v.agents.filter(x => !x.code).map(x => x.verdict))], ['practice']); assert.ok(v.agents.every(x => !x.real)); const bad = v.agents.filter(x => !x.code && x.last.checks.slice(1).some(c => !c.ok)); assert.deepEqual(bad.map(x => x.id), []);
  assert.equal((await a.get('/state')).steps.find(s => s.key.startsWith('check')) , undefined);
});
test('with receipts from Claude every agent can be proven, each with its own receipt', async t => {
  const a = await boot(t, { brain: receipts() }), v = await a.all(), l = v.agents.filter(x => !x.code); assert.deepEqual(l.filter(x => x.verdict !== 'real').map(x => [x.id, x.last.checks.filter(c => !c.ok)]), []); assert.equal(v.proven, 15); assert.equal(new Set(l.map(x => x.last.checks[0].note)).size, 15); assert.equal(v.agents.find(x => x.id === 'publisher').verdict, 'none'); assert.equal(v.agents.find(x => x.id === 'orchestrator').verdict, 'none');
  await a.post('/jobs', { brief: 'x' }); await until(async () => (await a.get('/state')).jobs[0].state === 'done'); const w = await a.get('/proof'); assert.equal(w.agents.find(x => x.id === 'orchestrator').verdict, 'real'); assert.deepEqual(w.agents.filter(x => x.verdict === 'check').map(x => [x.id, x.last.checks]), []);
});
test('a wrong answer, an invented link and a missed trap are all shown', async t => {
  const a = await boot(t, { brain: receipts((text, o) => o.agent === 'fact-checker' ? text.replace('"ok":false', '"ok":true') : o.agent === 'trend-scout' ? text.replace('https://example.com/trend-1', 'https://made-up.example/x') : o.agent === 'compliance-reviewer' ? '{"summary":"fine","pass":true,"problems":[]}' : text) }), v = await a.all(), miss = id => { const x = v.agents.find(y => y.id === id); assert.equal(x.verdict, 'check'); return x.last.checks.filter(c => !c.ok).map(c => c.t).join(); };
  assert.match(miss('fact-checker'), /wrong year/); assert.match(miss('trend-scout'), /links came from/); assert.match(miss('compliance-reviewer'), /income promise/); assert.equal(v.proven, 12);
});
test('the test ends at once when Claude refuses the key, and says why', async t => {
  let n = 0; const brain = { by: 'claude', spent: () => 0, ask: async () => { n++; throw new Stop('key', 'Claude did not accept the key.'); } }; const a = await boot(t, { brain }); await a.post('/proof'); const v = await until(async () => { const v = await a.get('/proof'); return v.run && !v.run.on && v; }); assert.ok(n <= 3); assert.equal(v.proven, 0); assert.ok(v.run.why); assert.equal((await a.post('/proof', { agents: ['nobody'] })).status, 404);
});
test('the receipt is the id and the model that Claude really sent back', async () => {
  const msg = { id: 'msg_abc', model: 'claude-other', stop_reason: 'end_turn', content: [], usage: { input_tokens: 5, output_tokens: 5 } }, client = { beta: { messages: { stream: () => ({ on() {}, finalMessage: async () => msg }) } } }, db = { get: () => ({ s: 0, t: 0 }), setting: (k, d) => d, insert() {} }; const r = await makeClaude({ db, key: () => 'k', client }).ask({ agent: 'x', system: '', prompt: 'x' }); assert.deepEqual(r.ids, ['msg_abc']); assert.equal(r.model, 'claude-other');
});
