import test from 'node:test';
import assert from 'node:assert/strict';
import { nodes, count } from '../public/nodes.js';
const trail = [{ id: 1, q: 'captions', at: '', sites: [{ url: 'https://www.a.com/x?u=1', title: 'A' }, { url: 'https://b.com/', title: 'B' }, { url: 'https://c.com/', title: 'C' }], error: null }];
test('the tree shows used, dropped and unused pages, and never invents one', () => {
  const n = nodes({ state: 'done', trail, out: { summary: 'S', findings: [{ title: 'F', url: 'https://a.com/x' }, { title: 'G', url: 'https://unseen.com/' }], dropped: [{ url: 'https://b.com', why: 'Old' }] } }, { inputs: ['Brief'] });
  const site = t => n.find(x => x.k === 'site' && x.label === t); assert.equal(site('A').st, 'ok'); assert.equal(site('B').st, 'drop'); assert.equal(site('B').why, 'Old'); assert.equal(site('C').st, 'dim');
  assert.equal(n.filter(x => x.k === 'site').length, 3); assert.equal(n.find(x => x.label === 'F').p, site('A').id); assert.match(n.find(x => x.label === 'G').note, /did not see this page/); assert.equal(n.at(-1).id, 'out'); assert.deepEqual(count(n), { searches: 1, tools: 0, pages: 3, used: 1, dropped: 1, results: 2 });
});
test('a tool is its own kind of branch, with what it found, and skills are not counted as results', () => {
  const n = nodes({ state: 'done', skills: ['Judge a source'], trail: [{ tool: 'news_search', q: 'News search: film', note: '3 articles', sites: [{ url: 'https://a.com/x', title: 'A' }] }, { tool: 'wikipedia', q: 'Wikipedia: x', error: 'unavailable', note: 'No answer', sites: [] }], out: { summary: 'S', findings: [{ title: 'F', url: 'https://a.com/x' }] } });
  assert.equal(n.find(x => x.label === 'News search: film').why, '3 articles'); assert.equal(n.find(x => x.label === 'Wikipedia: x').st, 'drop'); assert.deepEqual(count(n), { searches: 0, tools: 2, pages: 1, used: 1, dropped: 1, results: 1 }); assert.equal(nodes({ state: 'working', trail: [{ tool: 'x', q: 'X', sites: [] }] })[0].st, 'live');
});
test('a running search is live, an unfinished agent has no delivery, and every branch has a parent', () => {
  const n = nodes({ state: 'working', trail: [{ q: 'x', sites: [] }] }); assert.equal(n[0].st, 'live'); assert.ok(!n.some(x => x.k === 'out'));
  const m = nodes({ state: 'done', trail: [], out: { hooks: [{ say: 'a' }], bodies: [{ angle: 'b', scenes: [{ say: 'c' }] }], captions: { x: 'hi' }, claims: [{ text: 't', source: '', ok: true }], pass: false, pick: { title: 'p' } } }), ids = new Set(m.map(x => x.id)); assert.ok(m.every(x => !x.p || x.p === 'root' || ids.has(x.p))); assert.equal(m.find(x => x.label === 't').st, 'drop');
});
