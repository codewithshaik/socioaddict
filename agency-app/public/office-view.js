import { source } from './live-view.js'; import { brief } from './kit-view.js';
import { $, S, esc, agent, status, STATE, PN, draw, when, still, call, toast } from './core.js';
import { create } from './vendor/office.js';
export const DEPT = { Command: 'Runs the day', Research: 'Finds what people care about', Strategy: 'Picks what to make', Creative: 'Writes and designs', Video: 'Builds the short video', Quality: 'Checks facts and rules', You: 'Your desk', Publishing: 'Posts what you approved', Growth: 'Learns from results' };
const ORDER = ['Research', 'Strategy', 'Creative', 'Video', 'Quality', 'You'];
let crew = ''; const names = () => S.data.agents.map(a => a.id + a.team + a.name + a.job).join();
let world = null, tags = {}, follow = true, lastStage = null;
export const ready = () => !!world;
export const focus = () => world?.focus() ?? { t: 'all' };
export function start() {
  try { world = create($('#scene'), { agents: S.data.agents, pick: f => { follow = false; go(f); }, moved: () => { follow = false; } }); }
  catch (e) { console.error(e); $('#scene').insertAdjacentHTML('beforeend', '<p class="no3d">3D does not work in this browser. Everything else does.</p>'); return; }
  for (const r of world.rooms) { const b = Object.assign(document.createElement('button'), { className: 'sign' }); b.dataset.do = 'room'; b.dataset.id = r.id; b.style.setProperty('--c', r.c); b.innerHTML = `<b>${r.id}</b><span></span>`; $('#tags').append(b); world.label('r' + r.id, b, () => world.room(r.id), () => world.focus().t === 'all'); tags['r' + r.id] = b; }
  for (const a of S.data.agents) { const b = Object.assign(document.createElement('button'), { className: 'who' }); b.dataset.do = 'agent'; b.dataset.id = a.id; b.innerHTML = `<b>${esc(a.name)}</b><span></span>`; $('#tags').append(b); world.label(a.id, b, () => world.head(a.id), () => { const f = world.focus(); return f.t === 'room' && f.id === a.team; }); tags[a.id] = b; }
  crew = names(); world.theme(true); document.fonts.load('800 40px Overpass').then(() => { world.redraw(); paint(); });
  const f = location.hash.split('/'); go(f[1] === 'agent' && agent(f[2]) ? { t: 'agent', id: f[2] } : f[1] === 'room' && DEPT[f[2]] ? { t: 'room', id: f[2] } : { t: 'all' }, true);
}
export const visible = v => world?.run(v);
export function go(f, first) {
  if (f.t === 'agent' && !agent(f.id) || f.t === 'room' && !DEPT[f.id]) f = { t: 'all' }; if (!first && world && crew !== names()) return location.reload();
  if (!world) return panel(f); const phone = innerWidth < 760; $('#panel').hidden = f.t === 'all';
  world.pads(f.t === 'all' ? { r: 0, b: phone ? 150 : 135, t: 0 } : phone ? { r: 0, b: Math.round(innerHeight * .46), t: 0 } : { r: 430, b: 0, t: 0 }); world.go(f);
  if (!first) history.replaceState(null, '', f.t === 'all' ? '#office' : `#office/${f.t}/${f.id}`); $('#back').hidden = f.t === 'all'; $('#dock').hidden = f.t !== 'all'; paint(true);
}
/** People carry the finished work to the next department. */
export function stage(s, job) {
  if (!world || s === lastStage) return; const i = ORDER.indexOf(s), from = lastStage; lastStage = s; if (i < 0) return;
  const team = t => S.data.agents.filter(a => a.team === t && !a.own).map(a => a.id), a = s === 'Research' ? ['orchestrator'] : s === 'Creative' && from === 'Quality' ? ['fact-checker'] : team(ORDER[i - 1]), b = s === 'You' ? ['owner'] : team(s);
  Array.from({ length: Math.max(a.length, b.length) }, (_, n) => [a[n % a.length], b[n % b.length]]).filter((x, n, l) => l.findIndex(y => y[0] === x[0]) === n).forEach(([x, y]) => world.deliver(x, y));
  if (follow && job && focus().t !== 'agent') setTimeout(() => follow && (focus().t === 'room') && go({ t: 'room', id: s }), 1600);
}
const btn = (d, t, c = '', x = '') => `<button data-do="${d}" class="${c}" ${x}>${t}</button>`;
export const deskPosts = () => S.data.posts.filter(p => p.state === 'desk' || p.state === 'problem');
function dock() {
  const D = S.data, run = D.jobs.find(j => j.state === 'running'), q = D.jobs.filter(j => j.state === 'queued'), last = D.jobs[0], wait = deskPosts().length;
  if (run) { const i = ORDER.indexOf(run.stage); return `<div class="grow"><h2>${run.stage === 'You' ? 'Finished' : `${esc(run.stage)} is working`}</h2><ol class="route" aria-label="Where the work is">${ORDER.map((o, n) => `<li ${n < i ? 'data-s="past"' : n === i ? 'data-s="now" aria-current="step"' : ''}>${o}</li>`).join('')}</ol></div>${btn('more', q.length ? `Add another, ${q.length} waiting` : 'Add another')}${btn('stop', 'Stop', '', `data-id="${run.id}"`)}`; }
  const bad = last && ['failed', 'stopped'].includes(last.state);
  return `<form data-form="job"><label for="brief">${bad ? esc(last.error || 'The last job stopped.') : wait ? `${wait} ${wait === 1 ? 'post waits' : 'posts wait'} on your desk` : 'What should the agency make?'}</label><div class="line"><input id="brief" name="brief" maxlength="2000" autocomplete="off" placeholder="Leave empty and the Strategist picks today's best idea"><button class="main">Start the agents</button></div></form>${bad ? btn('again', 'Carry on', '', `data-id="${last.id}"`) : wait ? btn('desk', 'Open your desk', '') : ''}`;
}
const row = a => { const s = status(a.id); return `<button class="item" data-do="agent" data-id="${a.id}"><b>${esc(a.name)}</b><em data-s="${s.s}">${STATE[s.s]}</em><span>${esc(s.text.split('\n').slice(-2).join(' ')).slice(0, 170)}</span></button>`; };
export function result(o) {
  if (!o) return ''; const u = (x, y) => /^https?:/.test(x ?? '') ? ` <a href="${esc(x)}" target="_blank" rel="noreferrer noopener">${esc(y ?? 'Source')}</a>` : '';
  if (o.text) return `<p class="pre">${esc(o.text).replace(/https?:\/\/[^\s<)&]+/g, m => `<a href="${m}" target="_blank" rel="noreferrer noopener">${m}</a>`)}</p>`;
  const l = (o.findings ?? o.ideas ?? []).map(f => `<li><b>${esc(f.title)}</b>${f.score ? ` <small>${esc(f.score)} of 100</small>` : ''}<br>${esc(f.why)}${u(f.url ?? f.sources?.[0])}</li>`).join('');
  return `<p><b>${esc(o.summary)}</b></p>${l ? `<ul class="list">${l}</ul>` : ''}${(o.claims ?? []).map(c => `<p class="claim" data-ok="${!!(c.ok && c.source)}">${esc(c.text)}${u(c.source)}${c.fix ? `<br><small>${esc(c.fix)}</small>` : ''}</p>`).join('')}${Object.entries(o.captions ?? {}).map(([k, v]) => `<details data-k="c${k}"><summary>${PN[k] ?? esc(k)} caption</summary><p class="pre">${esc(v)}</p></details>`).join('')}${(o.hooks ?? []).map((h, i) => `<p>Hook ${i + 1}: ${esc(h.say || h.screen)}</p>`).join('')}${(o.scenes ?? []).map(s => `<p>${esc(s.say || s.screen)}</p>`).join('')}${o.image?.headline ? `<p>Headline: ${esc(o.image.headline)}</p>` : ''}${o.why ? `<p>${esc(o.why)}</p>` : ''}${(o.problems ?? []).map(p => `<p class="claim" data-ok="false">${esc(p.line)} ${esc(p.reason)}</p>`).join('')}`;
}
function panel(f, force) {
  const el = $('#panel'), D = S.data; if (f.t === 'all') { el.hidden = true; return; } let h = `<button class="close" data-do="whole" aria-label="Close">Close</button>`;
  if (f.t === 'room') {
    const l = D.agents.filter(a => a.team === f.id); h += `<h2>${esc(f.id === 'You' ? 'Your desk' : f.id)}</h2><p>${f.id === 'You' ? (deskPosts().length ? 'Nothing goes out until you say yes.' : 'Nothing is waiting for you.') : DEPT[f.id] + '.'}</p>`;
    h += f.id === 'You' ? deskPosts().map(p => `<button class="item" data-do="post" data-id="${p.id}"><b>${esc(p.title)}</b><em data-s="${p.state === 'problem' ? 'failed' : 'you'}">${p.state === 'problem' ? 'Not posted' : 'Look at it'}</em><span>${when(p.created)}</span></button>`).join('') + Object.entries(D.asks).map(([k, q]) => `<button class="item" data-do="agent" data-id="${k}"><b>${esc(agent(k).name)} asks</b><em data-s="you">Answer</em><span>${esc(q)}</span></button>`).join('') : l.map(row).join('');
    const i = ORDER.indexOf(f.id); if (i >= 0 && i < ORDER.length - 1) h += `<p class="next">When this department is done, the work goes to ${ORDER[i + 1] === 'You' ? 'your desk' : ORDER[i + 1]} on its own.</p>`;
  } else {
    const a = agent(f.id), s = status(a.id), st = s.step, live = st && S.live[st.id], tr = live?.trail ?? st?.trail ?? [], hunt = tr.filter(t => !t.tool).length, gear = tr.length - hunt, pages = tr.reduce((n, t) => n + t.sites.length, 0);
    h += `<button class="crumb" data-do="room" data-id="${a.team}">${a.team}</button><h2>${esc(a.name)}</h2><p>${esc(a.goal)}</p><p class="state"><em data-s="${s.s}">${STATE[s.s]}</em> ${source(st)}</p>`;
    if (D.asks[a.id]) h += `<form data-form="answer" data-id="${a.id}" class="askbox"><label for="ans">${esc(D.asks[a.id])}</label><textarea id="ans" name="text" rows="2"></textarea><button class="main">Send the answer</button></form>`;
    if (st) h += btn('tree', `${st.state === 'working' ? 'Watch the live tree' : 'Open the tree'}${[hunt && `, ${hunt} ${hunt === 1 ? 'search' : 'searches'}`, gear && `, ${gear} ${gear === 1 ? 'tool' : 'tools'} used`, pages && `, ${pages} ${pages === 1 ? 'page' : 'pages'}`].filter(Boolean).join('')}`, 'night', `data-id="${st.id}"`);
    h += s.s === 'working' ? `<div class="screen" id="screen" aria-live="off">${esc(s.text)}</div>` : s.s === 'failed' ? `<p class="bad">${esc(s.text)}</p>` : st?.out ? result(st.out) : s.s === 'off' ? `<p>${esc(s.text)}</p>` : '';
    if (!a.code) h += `<form data-form="task" data-id="${a.id}"><label for="task">Give ${esc(a.name)} a job of its own</label><textarea id="task" name="task" rows="2" maxlength="3000"></textarea><button>Send</button></form>`;
    h += brief(a) + `<details data-k="how"><summary>How this agent works</summary>${a.how.length ? `<ol>${a.how.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : `<p>${a.id === 'publisher' ? 'This is part of the app, not Claude. It sends exactly what you approved, once, and then asks each platform for the live link.' : 'This is part of the app, not Claude. It starts each department, passes the work on, sends failed work back once and stops at your desk.'}</p>`}${a.rules.map(x => `<p>${esc(x)}</p>`).join('')}</details>`;
  }
  el.hidden = false; draw(el, h, force);
}
export function paint(force) {
  if (world && crew !== names()) return location.reload(); // a new desk needs the room built again
  draw($('#dock'), dock()); panel(focus(), force); if (!world) return;
  for (const r of world.rooms) { const l = S.data.agents.filter(a => a.team === r.id).map(a => status(a.id).s), n = deskPosts().length, s = r.id === 'You' ? n ? 'you' : 'idle' : ['working', 'you', 'failed'].find(x => l.includes(x)) ?? (l.every(x => x === 'done') ? 'done' : 'idle'), t = tags['r' + r.id]; t.dataset.s = s; t.lastChild.textContent = r.id === 'You' ? n ? `${n} to look at` : 'Nothing waiting' : s === 'idle' ? 'Ready' : STATE[s]; }
  for (const a of S.data.agents) { const s = status(a.id); world.set(a.id, s.s, s.text); tags[a.id].dataset.s = s.s; tags[a.id].lastChild.textContent = STATE[s.s]; }
  const run = S.data.jobs.find(j => j.state === 'running'); world.tray(Math.min(8, deskPosts().length)); world.wall(run ? run.brief || "Today's best idea" : 'Ready for work', run ? `${run.stage} is working` : S.data.posts.length ? `${S.data.posts.length} posts made so far` : 'Tell us what to make');
  world.phones(['instagram', 'youtube', 'facebook', 'tiktok'].map(p => [PN[p], S.data.accounts.find(a => a.platform === p && a.state === 'connected')?.name]));
}
export function say(id) { const s = status(id); world?.set(id, s.s, s.text); const f = focus(), el = $('#screen'); if (el && f.t === 'agent' && f.id === id) { el.textContent = s.text; el.scrollTop = 1e6; } }
