/* One job goes through every department on its own. Each finished step is saved, so a restart carries on where it stopped. */
import { AGENTS, BY, WEB, CODE_ONLY, PLATFORMS, system } from './agents.js';
import { Stop, readJson } from './plan.js';
import { now, today } from './db.js';
import { clean, isUrl, contentDigest, urls } from './gate.js';
import { lessonsText } from './monitor.js';
import { recall, remember } from './more.js';
import { skillsFor } from './plus.js';
import { kitFor, kitText } from './skills.js';

export const J = '\n\nReply with one JSON object in exactly this shape and nothing else. Leave "ask" empty unless one short answer from the owner would really improve your next job.\n';
export const FIND = '{"summary":"one sentence","findings":[{"title":"max 12 words","why":"max 25 words","date":"YYYY-MM-DD or empty","url":"https address of its source"}],"dropped":[{"url":"https address you opened but will not use","why":"max 9 words"}],"ask":""}';
export const SHAPE = {
  plan: '{"summary":"one sentence","ideas":[{"title":"max 9 words","why":"max 15 words","score":0,"sources":["https address"]}],"pick":{"title":"max 9 words","goal":"","angle":"","audience":"","facts":[{"text":"","source":"https address"}]},"ask":""}',
  copy: '{"summary":"one sentence","captions":{"instagram":"full caption"},"ask":""}',
  image: '{"summary":"one sentence","image":{"headline":"max 9 words","rows":[{"label":"max 5 words","value":"max 6 words"}],"footer":"max 12 words"},"ask":""}',
  script: '{"summary":"one sentence","hooks":[{"say":"max 14 words","screen":"max 8 words"}],"bodies":[{"angle":"max 8 words","scenes":[{"say":"","screen":"max 8 words"}]}],"cta":{"say":"","screen":"max 6 words"},"ask":""}',
  pick: '{"summary":"one sentence","hook":1,"body":1,"why":"max 25 words","ask":""}',
  edit: '{"summary":"one sentence","scenes":[{"say":"","screen":"max 8 words","secs":4}],"ask":""}',
  facts: '{"summary":"one sentence","claims":[{"text":"the exact claim","source":"https address, or empty","ok":true,"fix":"empty if ok"}],"ask":""}',
  rules: '{"summary":"one sentence","pass":true,"problems":[{"line":"exact words","reason":"","fix":""}],"ask":""}',
};
const list = v => Array.isArray(v) ? v : [];
export const cleanImage = i => i?.headline ? { headline: clean(i.headline, 120), rows: list(i.rows).slice(0, 5).map(r => ({ label: clean(r?.label, 60), value: clean(r?.value, 70) })), footer: clean(i.footer, 120) } : null;
export const cleanCaptions = (c, allow) => Object.fromEntries(Object.entries(c ?? {}).map(([k, v]) => [k.toLowerCase(), clean(v)]).filter(([k, v]) => allow.includes(k) && v.trim()));
const scene = s => ({ say: clean(s?.say, 300), screen: clean(s?.screen, 90), ...(s?.secs ? { secs: Math.max(2, Math.min(10, Number(s.secs) || 4)) } : {}) });
export function cleanScript(s) {
  const hooks = list(s?.hooks).slice(0, 5).map(scene).filter(h => h.say || h.screen), bodies = list(s?.bodies).slice(0, 4).map(b => ({ angle: clean(b?.angle, 80), scenes: list(b?.scenes).slice(0, 7).map(scene) })).filter(b => b.scenes.length);
  return hooks.length && bodies.length ? { hooks, bodies, cta: scene(s.cta), hook: 1, body: 1, cut: null } : null;
}
const cleanClaims = c => list(c).slice(0, 25).map(x => { const source = isUrl(x?.source) ? x.source : ''; return { text: clean(x?.text, 300), source, ok: x?.ok === true && !!source, fix: clean(x?.fix, 300) }; });
/** The scenes of the chosen version: hook, body, call to action. */
export const versionScenes = (v, hook = v.hook, body = v.body) => v.cut && hook === v.hook && body === v.body ? v.cut : [v.hooks[hook - 1], ...v.bodies[body - 1].scenes, v.cta].filter(s => s?.say || s?.screen);
const show = p => `TITLE, internal: ${p.title}\nIMAGE WORDS: ${JSON.stringify(p.image)}\n${p.clip ? `FOOTAGE: ${p.clip.about || 'not described'}\nWORDS SPOKEN IN IT, not checked: ${p.clip.words || 'none written down'}\n` : ''}${Object.entries(p.captions).map(([k, v]) => `${PLATFORMS[k]?.name ?? k} CAPTION:\n${v}`).join('\n\n')}\n${p.video ? `VIDEO, every hook, body and ending:\n${JSON.stringify({ hooks: p.video.hooks, bodies: p.video.bodies, cta: p.video.cta, cut: p.video.cut })}` : ''}`;

export function makePipeline({ db, brain, emit, practice, toolbox = null }) {
  const running = new Map(); let busy = null, closed = false;
  const brandText = () => { const b = db.setting('brand', {}); return Object.entries({ name: 'Brand name', what: 'What it does', audience: 'Audience', voice: 'Voice', competitors: 'Competitors', facts: 'Checked facts, given by the owner', site: 'Website', never: 'Never say or do' }).map(([k, n]) => `${n}: ${b[k]?.trim() || 'not given'}`).join('\n'); };
  const recent = () => db.all("SELECT title FROM posts WHERE practice=? AND state!='rejected' AND created>? ORDER BY id DESC LIMIT 30", practice ? 1 : 0, new Date(Date.now() - 14 * 864e5).toISOString()).map(r => r.title).join('; ') || 'none';
  const context = (id, brief) => `TODAY: ${today()}\n\n<brand>\n${brandText()}\n</brand>\n\n<lessons>\n${lessonsText(db) || 'None yet.'}\n</lessons>\n\n<brain>\n${recall(db, `${brief} ${db.setting('brand', {}).what ?? ''}`) || 'Nothing saved yet.'}\n</brain>\n\nWHAT THE OWNER TOLD YOU BEFORE\n${db.setting('answers', {})[id] || 'Nothing yet.'}\n\nTHE OWNER ASKED FOR\n${brief || 'Nothing special. Choose the best idea for today.'}`;

  /** Runs one agent as a saved step. A finished step is never paid for twice. */
  async function step(job, key, agent, prompt, { json = true, web = WEB.has(agent) ? 5 : 0, ok = () => true, files, own = true } = {}) {
    let row = db.get('SELECT * FROM steps WHERE job IS ? AND key=?', job, key);
    if (row?.state === 'done') return JSON.parse(row.out);
    const id = row?.id ?? db.insert('steps', { job, key, agent, state: 'working', task: clean(prompt, 400), started: now() });
    db.update('steps', id, { state: 'working', error: null, out: null, trail: '[]', proof: null, started: now(), ended: null });
    const ctl = new AbortController(); running.set(id, ctl); let last = 0, usd = row?.usd ?? 0, tokens = row?.tokens ?? 0;
    emit('step', { id, agent, job, state: 'working' });
    const on = ({ text, trail }) => {
      if (trail) { db.update('steps', id, { trail: JSON.stringify(trail) }); emit('trail', { id, agent, trail }); }
      else if (Date.now() - last > 350) { last = Date.now(); emit('say', { id, agent, text: text.slice(-700) }); }
    };
    try {
      const note = [db.setting('notes', {})[agent], skillsFor(db, agent)].filter(Boolean).join('\n\n'); let out = null, extra = '', before = []; const kit = own ? kitFor(db, agent) : [], box = own ? toolbox?.forRun(agent, prompt) ?? null : null, more = [kitText(kit), box?.note].filter(Boolean).join('\n\n'), proof = { by: brain.by ?? 'unknown', ids: [], given: urls(prompt).slice(0, 150), skills: kit.map(s => s.name), tools: box?.names ?? [] };
      for (let go = 0; go < 2 && !out; go++) {
        const r = await brain.ask({ agent, key, system: system(BY[agent], note, more), prompt: prompt + extra, web, box, on: x => on(x.trail ? { trail: [...before, ...x.trail] } : x), files, signal: ctl.signal }); before = [...before, ...r.trail];
        usd += r.usd; tokens += r.tokens; proof.ids.push(...(r.ids ?? [])); if (r.model) proof.model = r.model; db.update('steps', id, { usd, tokens, trail: JSON.stringify(before), proof: JSON.stringify(proof) });
        if (!json) out = { text: r.text.trim() };
        else { const v = readJson(r.text); if (v && ok(v)) out = v; else extra = '\n\nYour last reply was not the JSON object asked for. Reply with only that object.'; }
      }
      if (!out) throw new Stop('shape', 'The answer came back in a form the app could not read, twice.');
      db.update('steps', id, { state: 'done', out: JSON.stringify(out), ended: now() });
      if (out.ask?.trim?.()) { const a = db.setting('asks', {}); a[agent] = clean(out.ask, 200); db.save('asks', a); }
      const seen = new Set(JSON.parse(db.get('SELECT trail FROM steps WHERE id=?', id).trail).flatMap(t => t.sites.map(s => s.url)));
      if (Array.isArray(out.findings)) for (const f of out.findings.slice(0, 8)) if (seen.has(f?.url)) remember(db, { area: 'Research', title: f.title, text: f.why, url: f.url, source: agent });
      emit('step', { id, agent, job, state: 'done' });
      return out;
    } catch (e) {
      const error = e instanceof Stop ? e.message : 'Something went wrong: ' + String(e.message).slice(0, 200);
      if (!closed) { db.update('steps', id, { state: 'failed', error, ended: now() }); emit('step', { id, agent, job, state: 'failed' }); }
      throw e instanceof Stop ? e : new Stop('unknown', error);
    } finally { running.delete(id); }
  }
  const stage = (job, s) => { db.update('jobs', job, { stage: s }); emit('stage', { job, stage: s }); };

  async function check(job, post, base, tag = '') {
    for (let round = 0; ; round++) {
      const k = tag + round;
      const f = await step(job, 'facts' + k, 'fact-checker', base('fact-checker') + `\n\n<work>\n${show(post)}\n</work>\n\nThe strategist's facts and sources: ${JSON.stringify(post.facts)}\n\nList every factual claim in the captions, the image and every part of the video. Opinions, questions and calls to action are not claims. A fact given under <brand> may use the brand's own website as its source. Set ok to false when a claim has no source or says more than its source.` + J + SHAPE.facts, { ok: v => Array.isArray(v.claims) });
      post.claims = cleanClaims(f.claims); const wrong = post.claims.filter(c => !c.ok); let why;
      if (wrong.length) { post.review = null; why = 'The fact checker sent it back:\n' + wrong.map(c => `"${c.text}": ${c.fix || 'no source found'}`).join('\n'); }
      else {
        const v = await step(job, 'rules' + k, 'compliance-reviewer', base('compliance-reviewer') + `\n\n<work>\n${show(post)}\n</work>\n\nChecked claims: ${JSON.stringify(post.claims)}\n${post.clip ? 'The picture is footage the owner added. The owner confirmed the right to use it and watches it before approving.' : 'The image and the text video are drawn by the app with no outside footage, photo, music or real person. The owner confirms rights for any file they add.'}\nPosts from the last 14 days: ${recent()}` + J + SHAPE.rules, { ok: v => typeof v.pass === 'boolean' });
        post.review = { pass: v.pass === true, at: now(), notes: list(v.problems).slice(0, 8).map(p => clean([p?.line && `"${p.line}"`, p?.reason, p?.fix].filter(Boolean).join(' '), 400)), digest: contentDigest(post) };
        if (post.review.pass) return post;
        why = 'The compliance reviewer sent it back:\n' + post.review.notes.join('\n');
      }
      if (round) return post;
      if (job) stage(job, 'Creative');
      await fix(job, post, base, tag, why);
      if (job) stage(job, 'Quality');
    }
  }
  async function fix(job, post, base, tag, why) {
    const p = `\n\n<work>\n${show(post)}\n</work>\n\nCHANGE NEEDED\n${why}\n\nReturn your part in full. Change only what is needed.`;
    const [c, i, s] = await Promise.all([
      step(job, `copy${tag}fix`, 'copywriter', base('copywriter') + p + J + SHAPE.copy, { ok: v => v.captions }),
      post.image ? step(job, `image${tag}fix`, 'visual-designer', base('visual-designer') + p + J + SHAPE.image, { ok: v => v.image }) : null,
      post.video ? step(job, `script${tag}fix`, 'video-scriptwriter', base('video-scriptwriter') + p + J + SHAPE.script, { ok: v => !!cleanScript(v) }) : null]);
    post.captions = { ...post.captions, ...cleanCaptions(c.captions, Object.keys(post.captions)) };
    if (i) post.image = cleanImage(i.image) ?? post.image;
    if (s) { const n = cleanScript(s); post.video = { ...n, hook: Math.min(post.video.hook, n.hooks.length), body: Math.min(post.video.body, n.bodies.length) }; }
    if (post.media) post.media = post.media.filter(m => m.own);
    post.approval = null;
  }

  /** A post around footage the owner already has: captions, the checks, then the desk. */
  async function clipWork(j) {
    const f = db.get('SELECT * FROM footage WHERE id=?', j.footage), base = id => context(id, j.brief), plats = db.setting('platforms', ['instagram', 'youtube', 'facebook']); if (!f) throw new Stop('input', 'That footage is gone.');
    stage(j.id, 'Creative'); const about = [f.about, f.note].filter(Boolean).join(' ');
    const c = await step(j.id, 'copy', 'copywriter', base('copywriter') + `\n\n<work>\nTHE FOOTAGE: ${f.title}\nWHAT IT SHOWS: ${about || 'not described'}\nWORDS SPOKEN IN IT: ${f.words || 'not written down'}\n</work>\n\nWrite one caption for each of: ${plats.join(', ')}. Use those names as the keys. Say only what the footage or <brand> supports.\n${plats.map(p => `${p}: ${PLATFORMS[p].guide}`).join('\n')}` + J + SHAPE.copy, { ok: v => Object.keys(cleanCaptions(v.captions, plats)).length });
    const post = { title: clean(f.title, 90), goal: '', facts: [], captions: cleanCaptions(c.captions, plats), image: null, video: null, clip: { about, words: f.words }, media: [{ file: f.file, name: f.title, type: f.type, size: f.size, own: true, label: '', use: true, at: now() }], claims: null, review: null, approval: null, rights: true };
    stage(j.id, 'Quality'); await check(j.id, post, base);
    if (!db.get('SELECT 1 x FROM posts WHERE job=?', j.id)) emit('post', { id: db.insert('posts', { job: j.id, practice: practice ? 1 : 0, title: post.title, data: JSON.stringify(post), state: 'desk', created: now() }) });
    stage(j.id, 'You');
  }
  async function work(j) {
    if (j.footage) return clipWork(j);
    const base = id => context(id, j.brief), plats = db.setting('platforms', ['instagram', 'youtube', 'facebook']);
    stage(j.id, 'Research');
    const names = ['trend-scout', 'breakout-analyst', 'audience-analyst'];
    const found = await Promise.allSettled(names.map(n => step(j.id, n, n, base(n) + '\n\nSearch the web, then give 4 to 7 findings, strongest first. Every finding needs the address of a page you really saw.' + J + FIND, { ok: v => Array.isArray(v.findings) })));
    const good = found.filter(f => f.status === 'fulfilled'), bad = found.find(f => f.status === 'rejected');
    if (bad && (good.length < 2 || bad.reason.code !== 'shape')) throw bad.reason;
    stage(j.id, 'Strategy');
    const plan = await step(j.id, 'plan', 'strategist', base('strategist') + `\n\n<work>\n${names.map((n, i) => found[i].status === 'fulfilled' ? `${BY[n].name}: ${JSON.stringify(found[i].value)}` : `${BY[n].name}: no result`).join('\n\n')}\n</work>\n\nPosts from the last 14 days, do not repeat them: ${recent()}\n\nScore 5 to 12 ideas, then pick one that works as a single image and as a short text video.` + J + SHAPE.plan, { ok: v => v.pick?.title });
    if (!db.get('SELECT 1 x FROM ideas WHERE source=?', 'job ' + j.id)) for (const i of list(plan.ideas).slice(0, 12)) if (i?.title && i.title !== plan.pick.title) db.insert('ideas', { title: clean(i.title, 120), note: clean(i.why, 200), source: 'job ' + j.id, score: Math.max(0, Math.min(100, Math.round(+i.score || 0))), urls: JSON.stringify(list(i.sources).filter(isUrl).slice(0, 4)), created: now() });
    stage(j.id, 'Creative');
    const brief = `\n\n<work>\nTHE BRIEF: ${JSON.stringify(plan.pick)}\n</work>\n\nUse only facts in the brief or in <brand>.`;
    const [c, i, s] = await Promise.all([
      step(j.id, 'copy', 'copywriter', base('copywriter') + brief + `\n\nWrite one caption for each of: ${plats.join(', ')}. Use those names as the keys.\n${plats.map(p => `${p}: ${PLATFORMS[p].guide}`).join('\n')}` + J + SHAPE.copy, { ok: v => Object.keys(cleanCaptions(v.captions, plats)).length }),
      step(j.id, 'image', 'visual-designer', base('visual-designer') + brief + '\n\nWrite the words for one 1080 by 1350 image: a headline, 3 to 5 rows with a label and a value, and a footer.' + J + SHAPE.image, { ok: v => v.image?.headline }),
      step(j.id, 'script', 'video-scriptwriter', base('video-scriptwriter') + brief + '\n\nWrite 5 hooks, 3 bodies of 3 to 5 scenes, and one call to action. Any hook must work with any body.' + J + SHAPE.script, { ok: v => !!cleanScript(v) })]);
    const post = { title: clean(plan.pick.title, 90), goal: clean(plan.pick.goal, 200), facts: list(plan.pick.facts).slice(0, 12), captions: cleanCaptions(c.captions, plats), image: cleanImage(i.image), video: cleanScript(s), media: [], claims: null, review: null, approval: null, rights: false };
    stage(j.id, 'Video');
    const pick = await step(j.id, 'pick', 'clip-producer', base('clip-producer') + `\n\n<work>\n${JSON.stringify(post.video)}\n</work>\n\nChoose the best hook number and body number.` + J + SHAPE.pick, { ok: v => Number.isInteger(v.hook) });
    post.video.hook = Math.max(1, Math.min(post.video.hooks.length, pick.hook)); post.video.body = Math.max(1, Math.min(post.video.bodies.length, Math.round(+pick.body) || 1));
    const cut = await step(j.id, 'edit', 'video-editor', base('video-editor') + `\n\n<work>\n${JSON.stringify(versionScenes(post.video))}\n</work>\n\nGive the final scenes in order. Tighten the words, but add no new fact.` + J + SHAPE.edit, { ok: v => list(v.scenes).length > 1 });
    post.video.cut = list(cut.scenes).slice(0, 9).map(scene);
    stage(j.id, 'Quality');
    await check(j.id, post, base);
    if (!db.get('SELECT 1 x FROM posts WHERE job=?', j.id)) {
      const id = db.insert('posts', { job: j.id, practice: practice ? 1 : 0, title: post.title, data: JSON.stringify(post), state: 'desk', created: now() });
      if (j.idea) db.update('ideas', j.idea, { state: 'made' });
      emit('post', { id });
    }
    stage(j.id, 'You');
  }

  async function next() {
    if (busy || closed) return;
    const j = db.get("SELECT * FROM jobs WHERE state IN ('running','queued') ORDER BY state DESC, id LIMIT 1"); if (!j) return;
    busy = j.id; db.update('jobs', j.id, { state: 'running', error: null }); emit('job', { id: j.id, state: 'running' });
    try { await work(j); db.update('jobs', j.id, { state: 'done', ended: now() }); }
    catch (e) {
      for (const [id, c] of running) if (db.get('SELECT job FROM steps WHERE id=?', id)?.job === j.id) c.abort();
      if (!closed) db.update('jobs', j.id, { state: e.code === 'stopped' ? 'stopped' : 'failed', error: e.message, ended: now() });
    } finally { busy = null; if (!closed) { emit('job', { id: j.id }); setImmediate(next); } }
  }

  /** A question or task for one agent, outside any job. */
  function soloRun(agent, task) {
    if (CODE_ONLY.has(agent)) throw new Stop('input', `${BY[agent].name} is part of the app itself and does not take tasks.`);
    const key = `solo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const done = step(null, key, agent, context(agent, task.slice(0, 600)).replace(/THE OWNER ASKED FOR[\s\S]*$/, '') + `\n\nTASK FROM THE OWNER\n${task}\n\nAnswer in plain text under 300 words, the result first. Give the https address for any outside fact.`, { json: false }); done.catch(() => {});
    return { id: db.get('SELECT id FROM steps WHERE key=?', key).id, done };
  }
  /** After the owner edits or asks for a change, the words go through Quality again. */
  async function recheck(postId, change) {
    const row = db.get('SELECT * FROM posts WHERE id=?', postId), post = JSON.parse(row.data), base = id => context(id, change || ''), tag = `p${postId}-${Date.now()}-`;
    db.update('posts', postId, { state: 'checking' }); emit('post', { id: postId });
    try { if (change) await fix(null, post, base, tag + 'you', 'The owner asked for this:\n' + change); await check(null, post, base, tag); }
    catch (e) { post.problem = e.message; }
    finally { if (!closed) { db.update('posts', postId, { state: 'desk', data: JSON.stringify({ ...post, problem: post.review?.pass ? null : post.problem ?? null }) }); emit('post', { id: postId }); } }
  }
  return {
    start(brief, idea = null, footage = null) { const id = db.insert('jobs', { brief: clean(brief, 3000), state: 'queued', stage: 'Command', practice: practice ? 1 : 0, idea, footage, created: now() }); emit('job', { id }); setImmediate(next); return id; },
    stop(id) { const j = db.get('SELECT * FROM jobs WHERE id=?', id); if (!j) return; if (j.state === 'queued') db.update('jobs', id, { state: 'stopped', ended: now() }); for (const [s, c] of running) if (db.get('SELECT job FROM steps WHERE id=?', s)?.job === id) c.abort(); emit('job', { id }); },
    again(id) { const j = db.get('SELECT * FROM jobs WHERE id=?', id); if (j && ['failed', 'stopped'].includes(j.state)) { db.update('jobs', id, { state: 'queued', error: null, ended: null }); emit('job', { id }); setImmediate(next); } },
    soloRun, solo: (agent, task) => soloRun(agent, task).id, recheck, step, context,
    resume() { db.run("UPDATE steps SET state='failed', error='The app was closed while this was running.' WHERE state='working'"); db.run("UPDATE posts SET state='desk' WHERE state='checking'"); setImmediate(next); },
    close() { closed = true; for (const c of running.values()) c.abort(); },
    idle: () => !busy && !running.size,
  };
}
export { AGENTS };
