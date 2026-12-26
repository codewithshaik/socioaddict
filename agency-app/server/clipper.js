/* The owner's own Auto Clipper account, through its agent connection. Sign-in is OAuth with PKCE, so no password reaches this app. */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createWriteStream, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline as pipe } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { now } from './db.js';
import { entries, streams } from './zip.js';
const HOME = 'https://autoaiclipper.com', SCOPE = 'mcp:read mcp:analyze mcp:edit mcp:render';
const fail = (status, m, code) => { throw Object.assign(new Error(m), { status, code }); };
const cut = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n), num = v => Number.isFinite(+v) ? +v : 0;
const ID = /^[\w-]{8,80}$/, ENDED = /^(complete|failed|cancel|needs_input|error)/i;
export const mmss = ms => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600); return (h ? h + ':' : '') + String(Math.floor(s / 60) % 60).padStart(h ? 2 : 1, '0') + ':' + String(s % 60).padStart(2, '0'); };

export function makeClipper({ db, secrets, saveSecret, emit, files, practice, fetch: f = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), add }) {
  let login = null, session = null, seq = 0, closed = false, finding = false, looking = false, renewing = null; const bringing = new Set();
  const tok = () => practice ? null : secrets().clipper?.token ?? null, on = () => !!tok();
  const work = () => db.setting('clipperWork', null), setWork = w => { db.save('clipperWork', w); emit('clipper'); }, note = e => { db.save('clipperError', e ? cut(e, 300) : ''); emit('clipper'); };
  const http = (u, o = {}, ms = 60e3) => f(u, { redirect: 'error', ...o, signal: AbortSignal.timeout(ms) }).catch(() => fail(502, 'Auto Clipper did not answer. Try again in a minute.', 'offline'));

  /* ---- sign-in ---- */
  async function connect(back) {
    if (practice) fail(409, 'Practice does not use your accounts. Open the real app to connect Auto Clipper.');
    let c = secrets().clipper?.client;
    if (!c || c.back !== back) { const r = await http(HOME + '/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Agency app', redirect_uris: [back], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'client_secret_post', scope: SCOPE }) }), v = await r.json().catch(() => ({})); if (!r.ok || !v.client_id) fail(502, 'Auto Clipper did not accept this app. ' + cut(v.error_description, 160)); c = { id: v.client_id, secret: v.client_secret ?? '', back }; saveSecret('clipper', { ...secrets().clipper, client: c }); }
    const verifier = randomBytes(48).toString('base64url'), state = randomBytes(24).toString('base64url'); login = { verifier, state, at: Date.now() };
    return { url: `${HOME}/authorize?${new URLSearchParams({ response_type: 'code', client_id: c.id, redirect_uri: back, scope: SCOPE, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', resource: HOME + '/mcp' })}` };
  }
  async function trade(body) {
    const c = secrets().clipper?.client; if (!c) fail(409, 'Connect Auto Clipper again.', 'login'); const r = await http(HOME + '/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...body, client_id: c.id, ...(c.secret ? { client_secret: c.secret } : {}), resource: HOME + '/mcp' }).toString() }), v = await r.json().catch(() => ({}));
    if (!r.ok || !v.access_token) { if (r.status < 500 && r.status !== 429) { const s = secrets().clipper; saveSecret('clipper', { client: s?.client }); fail(409, 'Auto Clipper signed you out. Connect it again.', 'login'); } fail(502, 'Auto Clipper could not renew the sign-in. Try again in a minute.', 'offline'); }
    saveSecret('clipper', { client: c, token: { access: v.access_token, refresh: v.refresh_token ?? body.refresh_token ?? '', until: Date.now() + (num(v.expires_in) || 3600) * 1000 - 60e3 } });
  }
  async function back(q) {
    const l = login; login = null; if (!l || Date.now() - l.at > 15 * 6e4 || q.get('state') !== l.state) fail(400, 'This sign-in is too old. Press Connect again.'); if (q.get('error')) fail(400, 'You did not allow the connection.');
    await trade({ grant_type: 'authorization_code', code: q.get('code') ?? '', redirect_uri: secrets().clipper?.client?.back, code_verifier: l.verifier }); session = null; note(''); await load().catch(e => note(e.message));
  }
  const renew = () => renewing ??= trade({ grant_type: 'refresh_token', refresh_token: tok()?.refresh ?? '' }).finally(() => { renewing = null; });

  /* ---- the connection itself: JSON-RPC over HTTP ---- */
  async function rpc(method, params, notify) {
    const id = notify ? undefined : ++seq, r = await http(HOME + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + tok().access, ...(session?.id ? { 'mcp-session-id': session.id } : {}), ...(session ? { 'mcp-protocol-version': session.version } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) }, 120e3);
    if (r.status === 401) fail(401, 'Auto Clipper asks for a new sign-in.', 'token'); if (r.status === 404 && session) { session = null; fail(502, 'The connection was reset.', 'session'); } if (r.status === 429) fail(429, 'Too many requests to Auto Clipper. Wait a minute.', 'offline'); if (!r.ok) fail(502, 'Auto Clipper did not answer. Try again in a minute.', 'offline'); if (notify) { await r.body?.cancel?.(); return { r }; }
    const t = await r.text(), l = /event-stream/.test(r.headers.get('content-type') ?? '') ? t.split(/\r?\n\r?\n/).map(e => e.split(/\r?\n/).filter(x => x.startsWith('data:')).map(x => x.slice(5).trim()).join('\n')).filter(Boolean) : [t];
    for (const x of l) { let v; try { v = JSON.parse(x); } catch { continue; } if (v.id === id) { if (v.error) fail(502, 'Auto Clipper: ' + cut(v.error.message, 200)); return { r, v: v.result }; } } return fail(502, 'Auto Clipper sent an answer this app could not read.');
  }
  async function start() { const { r, v } = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'agency-app', version: '1.0.0' } }); session = { id: r.headers.get('mcp-session-id'), version: v?.protocolVersion ?? '2025-06-18' }; await rpc('notifications/initialized', {}, true); }
  /** Runs one tool. Only a call that was refused before it ran is repeated, so nothing is charged twice. */
  async function tool(name, args = {}) {
    if (!on()) fail(409, practice ? 'Practice does not use your accounts.' : 'Connect Auto Clipper in Connections first.', 'login'); if (tok().until < Date.now()) await renew();
    for (let n = 0; ; n++) try { if (!session) await start(); const { v } = await rpc('tools/call', { name, arguments: args }); let p = v?.structuredContent; if (!p) try { p = JSON.parse(v?.content?.find(c => c.type === 'text')?.text ?? ''); } catch { /* below */ } if (!p || typeof p !== 'object') fail(502, v?.isError ? cut(v.content?.[0]?.text, 200) || 'Auto Clipper could not do that.' : 'Auto Clipper sent an answer this app could not read.'); if (p.ok === false) fail(409, cut(p.text, 300) || 'Auto Clipper could not do that.', p.code); return p.data ?? {}; }
    catch (e) { if (n || !['token', 'session'].includes(e.code)) throw e; if (e.code === 'token') { session = null; await renew(); } }
  }

  /* ---- the work ---- */
  async function load() {
    const me = await tool('who_am_i'), m = await tool('list_media', { limit: 50 }), x = await tool('list_exports', { limit: 20 }).catch(() => ({ items: [] }));
    db.save('clipper', { at: now(), plan: cut(me.plan, 30), credits: me.credits ?? null, media: (m.items ?? []).filter(i => ID.test(i?.media_id)).map(i => ({ id: i.media_id, name: cut(i.filename, 120), size: num(i.size_bytes), at: num(i.created_at) * 1000 })), exports: (x.items ?? []).filter(i => ID.test(i?.job_id)).map(i => ({ id: i.job_id, title: cut(i.title, 160), state: cut(i.status, 30), clips: (i.clips ?? []).length || num(i.clip_count) })) }); note('');
  }
  async function find(b) {
    if (b.own !== true) fail(400, 'Confirm that you may use this video first.'); const media = db.setting('clipper', {}).media?.find(m => m.id === b.media); if (!media) fail(400, 'Choose a video first.'); if (finding) fail(409, 'It is already looking for moments.'); if (['sent', 'export'].includes(work()?.stage)) fail(409, 'Finish or hide the current export first.');
    const long = [30, 45, 60, 90, 120].includes(+b.long) ? +b.long : 60, lang = ['auto', 'en', 'hi', 'es', 'fr', 'de', 'ta', 'te', 'ur', 'pt'].includes(b.lang) ? b.lang : 'auto', w = { stage: 'finding', media, lang, layout: b.layout === 'fill' ? 'fill' : 'fit', long, from: now() }; finding = true; note(''); setWork(w); search(w).catch(() => {});
  }
  async function search(w) {
    try {
      const args = { media_id: w.media.id, count: 10, language: w.lang, max_length_seconds: w.long }; let got; const t0 = Date.now();
      for (let n = 0; ; n++) try { got = await tool('suggest_clips', args); break; } catch (e) { if (closed || work()?.from !== w.from) return; if (/two hours/i.test(e.message) && !args.end_seconds) { args.end_seconds = 7200; continue; } if (!['still_working', 'offline'].includes(e.code) || Date.now() - t0 > 40 * 6e4) throw e; await wait(n < 4 ? 4000 : 15000); }
      if (closed || work()?.from !== w.from) return; const l = (got.clips ?? []).filter(c => c?.end_ms - c?.start_ms >= 3000).slice(0, 10).map(c => ({ a: num(c.start_ms), b: num(c.end_ms), score: c.score == null ? null : num(c.score), text: cut(c.transcript_excerpt_untrusted ?? c.opening_quote_untrusted, 900) })); if (!l.length) fail(404, 'No good moments were found. Try a longer limit or another video.');
      setWork({ ...w, stage: 'choose', part: !!args.end_seconds, moments: l });
    } catch (e) { if (!closed && work()?.from === w.from) { setWork(null); note(e.message); } } finally { finding = false; }
  }
  async function quote(b) {
    let w = work(); if (!['choose', 'quote'].includes(w?.stage)) fail(409, 'Find the moments first.');
    if (w.stage === 'choose') {
      const picks = [...new Set((b.picks ?? []).map(Number))].filter(i => w.moments[i]).slice(0, 10).map(i => w.moments[i]); if (!picks.length) fail(400, 'Tick at least one moment.');
      const p = await tool('create_project', { media_id: w.media.id, title: cut(picks[0].text, 60) || w.media.name }), project = p.project_id ?? p.id; let t = 0; const elements = picks.map((c, i) => { const d = c.b - c.a, e = { element_id: 'clip-' + (i + 1), kind: 'clip', start_ms: t, end_ms: t + d, media_id: w.media.id, source_start_ms: c.a, source_end_ms: c.b }; t += d; return e; });
      const u = await tool('update_timeline', { project_id: project, expected_revision: p.revision, timeline: { version: 1, elements, settings: { layout: w.layout, captions: 'bold', language: w.lang } }, summary: 'Moments chosen in the Agency app' }); w = { ...w, picks, project, revision: u.revision };
    }
    const q = await tool('estimate_render', { project_id: w.project, expected_revision: w.revision }); if (q.approval_id == null || q.estimated_credits == null) fail(502, 'Auto Clipper gave no price, so nothing can be exported.'); setWork({ ...w, stage: 'quote', cost: num(q.estimated_credits), balance: q.credit_balance ?? null, approval: q.approval_id, quoted: Date.now(), key: 'agency-' + randomUUID() });
  }
  /** Spends credits, so it needs the price the owner saw. The same key is sent again after a lost answer, and is charged once. */
  async function order(b) {
    const w = work(); if (!['quote', 'sent'].includes(w?.stage)) fail(409, 'There is nothing to export.'); if (+b.cost !== w.cost) fail(409, 'The price changed. Look at it again.');
    if (w.stage === 'quote' && Date.now() - w.quoted > 9 * 6e4) { const old = w.cost; await quote({}); return { again: true, same: work().cost === old }; }
    setWork({ ...w, stage: 'sent' });
    try { const r = await tool('submit_render', { project_id: w.project, expected_revision: w.revision, approval_id: w.approval, approved_cost_credits: w.cost, confirmed: true, idempotency_key: w.key }), ids = (r.job_ids?.length ? r.job_ids : [r.job_id]).filter(Boolean).map(String); if (!ids.length) fail(502, 'Auto Clipper did not confirm the export.', 'offline'); setWork({ ...w, stage: 'export', jobs: ids.map(id => ({ id, state: 'queued', done: 0 })) }); }
    catch (e) { if (e.status !== 502) setWork({ ...w, stage: 'quote', quoted: 0 }); throw e; }
  }
  /** Downloads a finished export and puts each clip in the footage library. Doing it twice adds nothing twice. */
  async function bring(id, picks) {
    if (!ID.test(id)) fail(400, 'Choose an export first.'); if (bringing.has(id)) fail(409, 'These clips are already on their way.'); bringing.add(id); emit('clipper'); const tmp = join(files, `${randomUUID()}.part`);
    try {
      const x = await tool('get_export', { job_id: id }); if (!/^complete/i.test(x.status ?? '')) fail(409, 'This export is not finished yet.'); let u; try { u = new URL(x.download_url); } catch { fail(502, 'Auto Clipper gave no download link.'); } if (u.protocol !== 'https:' || !/^([a-z0-9-]+\.)*autoaiclipper\.com$/.test(u.hostname)) fail(502, 'Auto Clipper gave a link this app does not trust.');
      const r = await http(u, {}, 30 * 6e4); if (!r.ok || !r.body) fail(502, 'The clips could not be downloaded.'); let n = 0; await pipe(Readable.fromWeb(r.body), new Transform({ transform(c, _e, cb) { n += c.length; cb(n > 4e9 ? new Error('These clips are too big.') : null, c); } }), createWriteStream(tmp, { mode: 0o600 }));
      const info = (x.clips ?? []).filter(c => c.state === 'done' || !c.state), zip = /zip/.test(r.headers.get('content-type') ?? ''), l = zip ? entries(tmp).filter(e => /\.mp4$/i.test(e.name) && !/(^|\/)(\.|__MACOSX)/.test(e.name)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })) : [null]; if (!l.length) fail(502, 'There were no videos in this export.'); let added = 0;
      for (const [i, e] of l.slice(0, 30).entries()) { const c = l.length === info.length ? info[i] : null, m = picks?.find(p => c && Math.abs(p.a - c.start_ms) < 1500), text = cut(m?.text || c?.opening_quote_untrusted, 900); if (await add({ streams: e ? () => streams(e) : null, path: e ? null : tmp, key: `${id}:${i + 1}`, title: cut(text, 70) || `${cut(x.title, 60)}, clip ${i + 1}`, words: text, secs: c ? (c.end_ms - c.start_ms) / 1000 : null, note: c ? `From ${mmss(c.start_ms)} of ${cut(x.title, 100)}` : cut(x.title, 120) })) added++; }
      note(''); return { added };
    } finally { bringing.delete(id); if (existsSync(tmp)) unlinkSync(tmp); emit('clipper'); }
  }
  /** Follows an export that is running, and brings the clips in when it ends. */
  async function follow() {
    const w = work(); if (looking || closed || w?.stage !== 'export' || !on()) return; looking = true;
    try {
      const jobs = []; for (const j of w.jobs) if (ENDED.test(j.state)) jobs.push(j); else { const x = await tool('get_export', { job_id: j.id }); jobs.push({ ...j, state: cut(x.status, 30), done: num(x.progress_percent) }); }
      for (const j of jobs) if (/^complete/i.test(j.state) && !j.in) { await bring(j.id, w.picks); j.in = true; }
      if (!closed && work()?.key === w.key && JSON.stringify(jobs) !== JSON.stringify(w.jobs)) { setWork({ ...w, jobs }); if (jobs.every(j => ENDED.test(j.state))) load().catch(() => {}); }
    } catch (e) { if (!closed) note(e.message); } finally { looking = false; }
  }
  return {
    back, follow, on, connect,
    api: {
      'GET /api/clipper': () => ({ on: on(), practice, ...db.setting('clipper', {}), work: work(), error: db.setting('clipperError', ''), bringing: [...bringing] }),
      'POST /api/clipper/off': async () => { const s = secrets().clipper; saveSecret('clipper', null); session = null; db.run("DELETE FROM settings WHERE k IN ('clipper','clipperWork','clipperError')"); if (s?.token && s.client) await http(HOME + '/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: s.token.refresh || s.token.access, client_id: s.client.id, client_secret: s.client.secret }).toString() }, 15e3).catch(() => {}); emit('clipper'); emit('settings'); },
      'POST /api/clipper/load': load, 'POST /api/clipper/find': (_, b) => find(b), 'POST /api/clipper/quote': (_, b) => quote(b), 'POST /api/clipper/order': (_, b) => order(b),
      'POST /api/clipper/clear': () => { setWork(null); note(''); }, 'POST /api/clipper/bring': (_, b) => bring(String(b.id)),
    },
    resume() { if (['finding'].includes(work()?.stage)) { const w = work(); finding = true; search(w).catch(() => {}); } follow(); }, close() { closed = true; },
  };
}
