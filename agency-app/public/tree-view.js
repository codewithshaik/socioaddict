import { $, S, esc, agent, status, still, link, readable } from './core.js';
import { Tree } from './tree.js';
import { nodes, count } from './nodes.js';
let tree = null, id = null, old = null, sel = null;
const find = () => S.data.steps.find(s => s.id === id) ?? old;
export const showing = () => id;
export function open(step) {
  id = step.id; old = step; sel = null; const d = $('#tree'); if (!d.open) d.showModal(); $('#t-list').hidden = true; $('[data-do=tree-list]').setAttribute('aria-pressed', 'false');
  tree?.stop(); const cv = $('#t-cv'); tree = Tree.create(cv, { still, pick: n => { sel = n; foot(); } }); paint(true);
}
export function close() { tree?.stop(); tree = null; id = null; $('#tree').close(); }
$('#tree').addEventListener('close', () => { tree?.stop(); tree = null; id = null; });
let N = [];
export function paint(fresh) {
  const s = find(); if (!s || !tree) return; if (s !== old) old = s; const live = S.live[s.id] ?? {}, on = s.state === 'working', b = S.data.brand.name || 'Your brand', team = agent(s.agent).team;
  const inputs = { Research: ['Your request', b, 'Past results'], Strategy: ['Web research', 'Competitors', 'Audience', b], Creative: ['The brief', b], Video: ['Hooks', 'Versions'], Quality: ['Captions', 'Image', 'Script'], Growth: ['Past results', 'Your request'], Publishing: ['Your request', b] }[team] ?? [b];
  N = nodes(s, { trail: on ? live.trail ?? s.trail : s.trail, inputs }); const c = count(N), phone = innerWidth < 700; $('#t-name').textContent = agent(s.agent).name;
  $('#t-state').textContent = [on ? 'Working now' : s.state === 'failed' ? s.error : 'Finished', !on && s.state === 'done' && { claude: 'real answer from Claude', practice: 'practice answer' }[s.by], c.searches && `${c.searches} ${c.searches === 1 ? 'search' : 'searches'}`, c.tools && `${c.tools} ${c.tools === 1 ? 'tool' : 'tools'} used`, c.pages && `${c.pages} ${c.pages === 1 ? 'page' : 'pages'}`, c.used && `${c.used} used`, c.dropped && `${c.dropped} left out`, c.results && `${c.results} ${c.results === 1 ? 'result' : 'results'}`].filter(Boolean).join(', ');
  tree.set(N, on, { t: phone ? 96 : 84, b: phone ? 150 : 120 }, fresh); foot(); if (!$('#t-list').hidden) list();
}
function foot() {
  const s = find(); if (!s) return; const say = s.state === 'working' ? readable(S.live[s.id]?.text).split('\n').at(-1) : '';
  $('#t-foot').innerHTML = sel ? `<h3>${esc(sel.full)}</h3><p>${esc(sel.st === 'drop' ? 'Left out. ' : sel.k === 'site' && sel.st === 'dim' ? 'Came up in the search, not used. ' : '')}${esc(sel.why || '')} ${esc(sel.note || '')}</p>${sel.url ? `<p>${link(sel.url, 'Open ' + sel.url.replace(/^https?:\/\//, '').slice(0, 60))}</p>` : ''}` : `<p>${esc(say || (s.state === 'working' ? 'New branches grow as the agent searches.' : 'Tap any light to read it. Pinch or scroll to zoom.'))}</p>`;
}
function list() { const kids = p => N.filter(n => n.p === p), li = n => `<li>${n.st === 'drop' ? 'Left out: ' : ''}${n.url ? link(n.url, n.full) : esc(n.full)}${n.why ? ` <small>${esc(n.why)}</small>` : ''}${kids(n.id).length ? `<ul>${kids(n.id).map(li).join('')}</ul>` : ''}</li>`; $('#t-list').innerHTML = `<ul>${kids('root').map(li).join('')}</ul>`; }
export const acts = { 'tree-close': close, 'tree-in': () => tree.zoom(1.4), 'tree-out': () => tree.zoom(.7), 'tree-list': (_, b) => { const l = $('#t-list'); l.hidden = !l.hidden; b.setAttribute('aria-pressed', !l.hidden); if (!l.hidden) list(); } };
export const live = step => { if (step === id) paint(); };
