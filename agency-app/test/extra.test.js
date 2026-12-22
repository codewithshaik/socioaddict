import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { makePractice } from '../server/practice.js';
import { AGENTS } from '../server/agents.js';
import { pieces, verdict } from '../server/extra.js';
import { automatic, fresh } from '../server/mail.js';
import { allowed } from '../server/team.js';

const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('waited too long'); await new Promise(r => setTimeout(r, 25)); } };
const temp = () => mkdtempSync(join(tmpdir(), 'agency-')), reply = (v, status = 200) => new Response(JSON.stringify(v), { status }), ago = d => new Date(Date.now() - d * 864e5).toISOString();
async function boot(t, opt = {}) {
  const dir = opt.dir ?? temp(), app = createApp({ dir, brain: makePractice(0), timers: false, movies: join(dir, 'none'), studioAt: 'http://127.0.0.1:9', findBrowser: () => null, ...opt }); await new Promise(r => app.server.listen(0, '127.0.0.1', r)); t.after(() => app.close());
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (path, body, h = {}) => { const r = await fetch(base + '/api' + path, body === undefined ? { headers: h } : { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...h }, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; };
  const good = async (path, body, h) => { const r = await call(path, body, h); assert.equal(r.status, 200, path + ' ' + JSON.stringify(r.body)); return r.body; };
  return { app, db: app.db, dir, base, call, good, state: () => good('/state') };
}
const key = (a, k, v) => writeFileSync(join(a.dir, 'keys.json'), JSON.stringify({ [k]: v }));
const makePost = async a => { await a.good('/jobs', { brief: 'x' }); return until(async () => { const s = await a.state(); return s.jobs[0].state === 'done' && s.posts[0]; }); };

test('a test names a winner only when the numbers are fair and clear', () => {
  const p = (views, likes, days = 5) => ({ views, likes, comments: 0, shares: 0, saves: null, published: ago(days) }), v = (m, ...r) => verdict(m, r).state;
  assert.equal(v('views', p(3000, 1), p(1000, 1)), 'won'); assert.equal(verdict('views', [p(1000, 1), p(3000, 1)]).best, 1); assert.equal(v('views', p(1200, 1), p(1000, 1)), 'even');
  assert.equal(v('views', p(3000, 1, 1), p(1000, 1)), 'wait'); assert.equal(v('views', p(3000, 1), null), 'wait'); assert.equal(v('views', p(200, 1), p(50, 1)), 'wait'); assert.equal(v('views', p(3000, 1, 30), p(1000, 1, 5)), 'unfair');
  assert.equal(v('rate', p(5000, 500), p(5000, 300)), 'won'); assert.equal(v('rate', p(500, 26), p(500, 24)), 'even'); assert.equal(v('rate', p(500, 0), p(500, 0)), 'even');
});
test('a clear winner becomes a lesson once, and mixed accounts are refused', async t => {
  const a = await boot(t), row = (id, account, views) => a.db.insert('results', { id, account, title: 'Post ' + id, url: '', published: ago(5), views, likes: 5, comments: 0, shares: 0, saves: 0, source: 'test', at: ago(0) }); row('r1', 'x', 4000); row('r2', 'x', 1000); row('r3', 'y', 10);
  assert.equal((await a.call('/tests', { name: 'Hook', items: ['r1', 'r3'] })).status, 400); await a.good('/tests', { name: 'Hook', metric: 'views', items: ['r1', 'r2'] }); const [x] = await a.good('/tests'); assert.equal(x.verdict.state, 'won');
  await a.good('/tests/' + x.id, { learn: true }); await a.good('/tests/' + x.id, { learn: true }); const l = (await a.state()).lessons.filter(l => l.by === 'test'); assert.equal(l.length, 1); assert.match(l[0].text, /Post r1/);
});
test('the same bank line counts once, also from two overlapping files', async t => {
  const a = await boot(t), r = (date, amount, label) => ({ date, amount, label }), one = [r('2026-12-01', 500, 'Client'), r('2026-12-02', -20, 'Coffee'), r('2026-12-02', -20, 'Coffee')];
  assert.deepEqual(await a.good('/bank', { rows: one }), { added: 3, had: 0 }); assert.deepEqual(await a.good('/bank', { rows: [...one, r('2026-12-03', -9.99, 'App')] }), { added: 1, had: 3 });
  const m = (await a.state()).money; assert.equal(m.length, 4); assert.equal(m.filter(x => x.kind === 'out').reduce((s, x) => s + x.amount, 0), 49.99); assert.equal((await a.call('/bank', { rows: [r('3 Dec', 5, 'x')] })).status, 400); assert.equal((await a.state()).money.length, 4);
});
test('an own agent works, keeps its history and cannot take a full room', async t => {
  const a = await boot(t), make = (name, team = 'Growth', more = {}) => a.call('/myagents', { name, team, job: 'Finds podcasts to join', how: '1. Search\n2. Compare', ...more });
  const first = await make('Podcast finder', 'Growth', { web: true }); assert.equal(first.status, 200); const id = first.body.id, s = await a.state(), me = s.agents.find(x => x.id === id); assert.deepEqual(me.how, ['Search', 'Compare']); assert.equal(me.web, true); assert.equal(me.own, true);
  assert.equal((await make('podcast FINDER')).status, 409); let last; for (let i = 0; i < 5; i++) last = await make('Helper ' + i); assert.equal(last.status, 409); assert.equal(AGENTS.filter(x => x.team === 'Growth').length, 5);
  await a.good(`/agents/${id}/task`, { task: 'Find three' }); await until(async () => (await a.good('/agents/' + id)).steps[0]?.state === 'done'); assert.equal((await a.call(`/myagents/${id}/delete`, {})).status, 409); assert.equal((await a.call('/myagents/strategist/delete', {})).status, 404);
  const spare = (await a.state()).agents.find(x => x.name === 'Helper 0'); await a.good(`/myagents/${spare.id}/delete`, {}); assert.ok(!(await a.state()).agents.some(x => x.id === spare.id)); assert.ok((await a.good('/activity/agents')).some(x => x.who === 'Podcast finder'));
});
test('an older version of a skill can come back', async t => {
  const a = await boot(t), id = a.db.insert('skills', { name: 'Tone', text: 'one', created: ago(0) }); await a.good('/skills', { id, name: 'Tone', text: 'two' });
  const old = await a.good(`/skills/${id}/old`); assert.equal(old.length, 1); assert.equal(old[0].text, 'one'); await a.good(`/skills/${id}/back`, { old: old[0].id }); assert.equal(a.db.get('SELECT text FROM skills WHERE id=?', id).text, 'one'); assert.equal((await a.good(`/skills/${id}/old`)).length, 2);
});
test('long documents are cut into notes without losing words', () => {
  const t = Array.from({ length: 900 }, (_, i) => `Line ${i}`).join('\n'), l = pieces(t); assert.ok(l.length > 1 && l.every(x => x.length <= 3800)); assert.equal(l.join('\n').replace(/\s+/g, ' '), t.replace(/\s+/g, ' ')); assert.deepEqual(pieces('  '), []); assert.equal(pieces('x'.repeat(9000)).join('').length, 9000);
});
test('a PDF is read by Claude and lands in the Brain, a strange file does not', async t => {
  let got; const p = makePractice(0), brain = { ...p, ask: o => o.key.startsWith('pdf-') ? (got = o, Promise.resolve({ text: '{"notes":[{"title":"Price","text":"It costs 20. Page 2"}]}', trail: [], usd: 0, tokens: 0 })) : p.ask(o) }, a = await boot(t, { brain });
  assert.deepEqual(await a.good('/brain/file', { name: 'Prices', data: Buffer.from('%PDF-1.4 x').toString('base64') }), { added: 1 }); assert.equal(got.files[0].source.media_type, 'application/pdf'); assert.ok((await a.good('/brain')).items.some(i => /It costs 20/.test(i.text ?? i.body ?? JSON.stringify(i)))); assert.equal((await a.call('/brain/file', { name: 'x', data: 'aGVsbG8=' })).status, 415);
});
test('Slack hears about each waiting item once and never learns the address of another site', async t => {
  const sent = []; const a = await boot(t, { slackFetch: async (u, o) => { sent.push(JSON.parse(o.body).text); return new Response('ok'); } }); assert.equal((await a.call('/slack', { url: 'https://evil.example/services/x' })).status, 400); await a.good('/slack', { url: 'https://hooks.slack.com/services/T0/B0/abc' }); assert.equal(sent.length, 1);
  await makePost(a); await a.app.tick(new Date('2026-12-22T07:00:00')); await until(() => sent.length === 2); assert.match(sent[1], /Waiting for your yes/); await a.app.tick(new Date('2026-12-22T07:01:00')); await new Promise(r => setTimeout(r, 60)); assert.equal(sent.length, 2); assert.ok(!JSON.stringify(await a.state()).includes('hooks.slack.com'));
});
test('a finished Style My Video file comes in once', async t => {
  const movies = temp(); writeFileSync(join(movies, 'My reel.mp4'), Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(500)])); writeFileSync(join(movies, 'notes.txt'), 'x'); const a = await boot(t, { movies });
  const s = await a.good('/studio'); assert.deepEqual(s.videos.map(v => [v.name, v.here]), [['My reel.mp4', false]]); assert.equal(s.here, false); await a.good('/studio/bring', { name: 'My reel.mp4' }); await a.good('/studio/bring', { name: 'My reel.mp4' }); assert.equal(a.db.get("SELECT COUNT(*) n FROM footage WHERE source='Style My Video'").n, 1); assert.equal((await a.good('/studio')).videos[0].here, true); assert.equal((await a.call('/studio/bring', { name: '../keys.json' })).status, 404);
});

test('voices: a free plan is refused, and the same line is paid for once', async t => {
  const asked = []; let tier = 'free', left = 1000; const voiceFetch = async (u, o) => { const p = new URL(u).pathname; if (p === '/v2/voices') return reply({ voices: [{ voice_id: 'v'.repeat(20), name: 'Asha', labels: { accent: 'indian' } }] }); if (p === '/v1/user/subscription') return reply({ tier, character_count: 0, character_limit: left }); asked.push(JSON.parse(o.body).text); return new Response(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(400)])); };
  const a = await boot(t, { voiceFetch }), voice = 'v'.repeat(20); await a.good('/keys', { voice: 'k'.repeat(30) }); assert.equal((await a.good('/voices')).free, true); assert.equal((await a.call('/voice', { voice, lines: ['Hello'] })).status, 409); assert.equal(asked.length, 0);
  tier = 'starter'; await a.good('/keys', { voice: 'k'.repeat(30) }); assert.deepEqual(await a.good('/voice/count', { voice, lines: ['Hello', 'Hello', 'Bye'] }), { lines: 2, characters: 8 }); const r = await a.good('/voice', { voice, lines: ['Hello', 'Bye'] }); await a.good('/voice', { voice, lines: ['Bye', 'Hello'] }); assert.deepEqual(asked, ['Hello', 'Bye']); assert.equal((await fetch(`${a.base}/files/${r.files[0].file}`)).headers.get('content-type'), 'audio/mpeg');
  left = 3; assert.match((await a.call('/voice', { voice, lines: ['Something longer'] })).body.error, /credits/); assert.ok(!JSON.stringify(await a.state()).includes('kkkk'));
});
test('Meta ad days come in once, in the right currency, and Instagram creators need an own account', async t => {
  const metaFetch = async (u, o) => { assert.match(o.headers.authorization, /^Bearer EAA/); const url = new URL(u), p = url.pathname.replace('/v25.0/', ''); assert.ok(!u.includes('EAA')); if (p === 'me/adaccounts') return reply({ data: [{ id: 'act_1', name: 'Main', currency: 'USD' }, { id: 'act_2', name: 'India', currency: 'INR' }] }); if (p === 'me/accounts') return reply({ data: [{ instagram_business_account: { id: '77', username: 'me' } }] });
    if (p === 'act_1/insights') return url.searchParams.get('after') ? reply({ data: [{ campaign_name: 'B', date_start: '2026-12-21', spend: '2.5', impressions: '10' }] }) : reply({ data: [{ campaign_name: 'A', date_start: '2026-12-20', spend: '10.50', impressions: '1000', inline_link_clicks: '20', actions: [{ action_type: 'lead', value: '3' }], action_values: [{ action_type: 'purchase', value: '42' }] }], paging: { next: 'x', cursors: { after: 'c' } } });
    if (p === '77') return reply({ business_discovery: { id: '9', username: 'maker', followers_count: 1000, media: { data: [{ id: '1', caption: 'Hi\nthere', permalink: 'https://www.instagram.com/reel/a', timestamp: '2026-12-20T10:00:00+0000', view_count: 5000, like_count: 10 }, { id: '2', timestamp: '2026-12-20T10:00:00+0000' }] } } }); return reply({ error: { code: 190 } }, 400); };
  const a = await boot(t, { metaFetch }); await a.good('/keys', { meta: 'EAA' + 'x'.repeat(60) }); await a.good('/meta/pull', {}); const s = await a.state(); assert.equal(s.ads.length, 2); const x = s.ads.find(r => r.name === 'A'); assert.deepEqual([x.spend, x.shown, x.clicks, x.leads, x.revenue], [10.5, 1000, 20, 3, 42]); assert.equal(s.ads.find(r => r.name === 'B').clicks, null); assert.match(s.meta.problems[0], /INR/); assert.ok(!JSON.stringify(s).includes('EAAx'));
});

/* A small mail server: it reads one mailbox out and takes one letter in. */
async function mailServer(t, mails) {
  const got = [], f = { got, slow: 0 }, socks = new Set(), srv = fn => new Promise(ok => { const s = net.createServer(c => { socks.add(c); c.on('error', () => {}); c.on('close', () => socks.delete(c)); fn(c); }); s.listen(0, '127.0.0.1', () => ok(s)); t.after(() => { for (const c of socks) c.destroy(); s.close(); }); });
  const lines = (c, fn) => { let b = ''; c.on('data', d => { b += d.toString('latin1'); let i; while ((i = b.indexOf('\r\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 2); fn(l); } }); };
  const imap = await srv(c => { const w = s => c.write(s + '\r\n'); w('* OK [CAPABILITY IMAP4rev1] hello'); let plain = null; lines(c, l => {
    if (plain) { const p = Buffer.from(l, 'base64').toString().split('\0'); const g = plain; plain = null; return w(p[2] === 'right' ? `${g} OK in` : `${g} NO [AUTHENTICATIONFAILED] no`); } const [g, cmd, ...rest] = l.split(' '), C = cmd?.toUpperCase(), a = rest.join(' ');
    if (C === 'CAPABILITY') w('* CAPABILITY IMAP4rev1'); else if (C === 'LOGIN') return w(/right/.test(a) ? `${g} OK in` : `${g} NO [AUTHENTICATIONFAILED] no`); else if (C === 'AUTHENTICATE') { plain = g; return w('+ '); } else if (C === 'LIST' || C === 'LSUB') w(`* ${C} (\\HasNoChildren) "/" "INBOX"`); else if (C === 'EXAMINE' || C === 'SELECT') { f.mode = C; w(`* ${mails.length} EXISTS`); w('* FLAGS (\\Seen \\Answered)'); w('* OK [UIDVALIDITY 7] ok'); w(`* OK [UIDNEXT ${mails.length + 1}] ok`); }
    else if (C === 'UID' && /^SEARCH/i.test(a)) w('* SEARCH ' + mails.map((_, i) => i + 1).join(' ')); else if (C === 'UID' && /^FETCH/i.test(a)) mails.forEach((m, i) => { const id = /^Message-ID: (.*)$/mi.exec(m)?.[1]; const env = `ENVELOPE (NIL "s" NIL NIL NIL NIL NIL NIL NIL ${id ? `"${id}"` : 'NIL'})`; c.write(`* ${i + 1} FETCH (UID ${i + 1} FLAGS () INTERNALDATE "21-Dec-2026 10:00:00 +0000" ${env} BODY[]<0> {${Buffer.byteLength(m)}}\r\n${m})\r\n`); }); else if (C === 'LOGOUT') { w('* BYE'); w(`${g} OK bye`); return c.end(); }
    w(`${g} OK done`); }); });
  const smtp = await srv(c => { const w = s => c.write(s + '\r\n'); w('220 hi'); let data = null; lines(c, l => { if (data) { if (l === '.') { const d = data.join('\n'); data = null; return setTimeout(() => { got.push(d); w('250 taken'); }, f.slow); } data.push(l); return; } const C = l.slice(0, 4).toUpperCase(); if (C === 'EHLO') { w('250-me'); w('250 AUTH PLAIN'); } else if (C === 'AUTH') w('235 in'); else if (C === 'DATA') { data = []; w('354 go'); } else if (C === 'QUIT') { w('221 bye'); c.end(); } else w('250 ok'); }); });
  f.opts = { tls: false, imap: '127.0.0.1', smtp: '127.0.0.1', imapPort: imap.address().port, smtpPort: smtp.address().port }; return f;
}
const mail = (from, subject, text, more = '') => `From: ${from}\r\nTo: me@shop.example\r\nSubject: ${subject}\r\nDate: Mon, 21 Dec 2026 10:00:00 +0000\r\n${more}Content-Type: text/plain; charset=utf-8\r\n\r\n${text}`;
test('emails from people arrive once, and an answer goes out only once and in the same thread', async t => {
  const m = await mailServer(t, [mail('Ravi <ravi@cafe.example>', 'Price?', 'What does it cost?\r\n\r\nOn Mon, me wrote:\r\n> old words', 'Message-ID: <a1@cafe.example>\r\n'), mail('News <news@list.example>', 'Sale', 'Buy', 'Message-ID: <n@x.example>\r\nList-Unsubscribe: <https://x.example>\r\n'), mail('me@shop.example', 'Self', 'x', 'Message-ID: <s@x.example>\r\n')]), a = await boot(t, { mailOpts: m.opts });
  const box = p => a.call('/mail', { address: 'me@shop.example', pass: p, imap: 'imap.localhost', smtp: 'smtp.localhost' });
  const bad = await box('wrong'); assert.equal(bad.status, 502); assert.match(bad.body.error, /did not accept/); const ok = await box('right'); assert.equal(ok.status, 200, JSON.stringify(ok.body)); await a.good('/talks/pull', {}); assert.equal(m.mode, 'EXAMINE', 'the mailbox is only read');
  const l = a.db.all("SELECT * FROM talks WHERE kind='email'"); assert.deepEqual(l.map(x => x.remote), ['<a1@cafe.example>']); assert.equal(l[0].who, 'Ravi'); assert.equal(l[0].text, 'What does it cost?'); m.slow = 150; const r = await Promise.all([a.call(`/talks/${l[0].id}/send`, { text: 'It costs 20.' }), a.call(`/talks/${l[0].id}/send`, { text: 'It costs 20.' })]); assert.deepEqual(r.map(x => x.status).sort(), [200, 409]); assert.equal(m.got.length, 1); assert.match(m.got[0], /In-Reply-To: <a1@cafe.example>/); assert.match(m.got[0], /To: ravi@cafe.example/); assert.match(m.got[0], /Subject: Re: Price\?/);
  assert.equal((await a.call(`/talks/${l[0].id}/send`, { text: 'It costs 20.' })).status, 409); assert.equal(m.got.length, 1); assert.ok(!JSON.stringify(await a.state()).includes('"right"')); assert.equal((await a.call('/mail', { address: 'x@hotmail.com', pass: 'y' })).status, 400);
});
test('drafts are written on their own only when that is on, and are never sent', async t => {
  const a = await boot(t), add = i => a.db.insert('talks', { kind: 'comment', remote: 'c' + i, account: 'x', platform: 'instagram', who: 'Mia', text: 'What does it cost?', at: ago(0), state: 'new' }); add(1); const T = new Date('2026-12-22T07:00:00'), one = () => a.db.get("SELECT * FROM talks WHERE remote='c1'"); await a.app.tick(T); await new Promise(r => setTimeout(r, 80)); assert.equal(one().draft, null); await a.good('/autodraft', { on: true }); await a.app.tick(T); await until(() => one().draft); assert.equal(one().state, 'new'); assert.equal(one().sent, null);
});
test('the words above a quote are kept, and newsletters are known', () => { assert.equal(fresh('Yes\n\nOn Tue, 3 Dec, A wrote:\n> no'), 'Yes'); assert.equal(fresh('Just this'), 'Just this'); const m = (h, from = 'a@b.co') => ({ headers: new Map(Object.entries(h)), from: { value: [{ address: from }] } }); assert.ok(automatic(m({ 'list-id': 'x' }))); assert.ok(automatic(m({}, 'no-reply@b.co'))); assert.ok(!automatic(m({}))); });

test('each role reaches only its own part', async t => {
  assert.ok(allowed('owner', 'POST', '/api/keys')); assert.ok(!allowed('manager', 'POST', '/api/keys')); assert.ok(allowed('manager', 'POST', '/api/posts/1/approve')); assert.ok(!allowed('editor', 'POST', '/api/posts/1/approve')); assert.ok(!allowed('editor', 'POST', '/api/anything-new')); assert.ok(!allowed(undefined, 'GET', '/api/state'));
  const a = await boot(t, { password: 'a-long-password' }), sign = async b => ({ cookie: (await a.call('/login', b)).headers.get('set-cookie')?.split(';')[0] }), me = await sign({ password: 'a-long-password' }); assert.equal((await a.call('/state')).status, 401);
  await a.good('/deals', { name: 'Secret client', stage: 'lead', value: 900 }, me); for (const [name, role] of [['Edi', 'editor'], ['Mana', 'manager']]) await a.good('/members', { name, role, password: 'ten-letters!' }, me); assert.equal((await a.call('/members', { name: 'Shorty', password: 'x' }, me)).status, 400); assert.equal((await a.call('/login', { name: 'Edi', password: 'nope-nope-nope' })).status, 401);
  const e = await sign({ name: 'edi', password: 'ten-letters!' }), s = await a.good('/state', undefined, e); assert.equal(s.me.role, 'editor'); assert.ok(!JSON.stringify(s).includes('Secret client')); for (const p of ['/members', '/usage', '/computer', '/activity/all', '/activity/business']) assert.equal((await a.call(p, undefined, e)).status, 403, p); for (const p of ['/keys', '/deals', '/money', '/settings', '/posts/1/approve', '/talks/1/send', '/bank']) assert.equal((await a.call(p, {}, e)).status, 403, p); await a.good('/ideas', { title: 'New idea' }, e);
  const m = await sign({ name: 'Mana', password: 'ten-letters!' }); assert.equal((await a.call('/keys', {}, m)).status, 403); assert.ok(JSON.stringify(await a.good('/state', undefined, m)).includes('Secret client')); const id = (await a.good('/members', undefined, me)).find(x => x.name === 'Edi').id; await a.good(`/members/${id}/delete`, {}, me); assert.equal((await a.call('/state', undefined, e)).status, 401);
});
test('films wait in a saved list, and only the hidden window may work on them', async t => {
  const a = await boot(t, { findBrowser: () => '/bin/false' }); const p = await makePost(a); assert.equal((await a.call('/films', { post: p.id, codes: ['H9B9-T9'] })).status, 400); assert.equal((await a.call('/maker/next', {})).status, 401); assert.equal((await a.call('/maker/open', { key: '' })).status, 401);
  await a.good('/films', { post: p.id, codes: ['H1B1-T1', 'H2B1-T1'] }); await a.good('/films', { post: p.id, codes: ['H1B1-T1'] }); assert.equal((await a.state()).films.length, 2); a.app.db.run("UPDATE films SET state='working', tries=2 WHERE code='H1B1-T1'"); a.app.resume(); const f = (await a.state()).films; assert.equal(f.find(x => x.code === 'H1B1-T1').state, 'failed'); assert.equal(f.find(x => x.code === 'H2B1-T1').state, 'waiting');
});
