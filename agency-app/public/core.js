export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const S = { data: null, live: {}, res: null };
export const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
export const PN = { instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn' };
export const agent = id => S.data.agents.find(a => a.id === id);
export const btn = (d, t, c = '', x = '') => `<button data-do="${d}" class="${c}" ${x}>${t}</button>`;
export const ago = t => { const m = (Date.now() - Date.parse(t)) / 6e4; return !t ? '' : m < 1 ? 'just now' : m < 60 ? `${Math.floor(m)} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };
export const COLOR = { Command: '#8b95a7', Research: '#ff6b6b', Strategy: '#4fd17f', Creative: '#5b9dff', Video: '#ff9d4d', Quality: '#b57cf0', Publishing: '#f27ab4', Growth: '#35c9ba' };
export const face = a => `<i class="face" style="--c:${COLOR[a.team] ?? '#8b95a7'}">${esc(a.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase())}</i>`;
export const ring = p => `<svg class="ring" viewBox="0 0 40 40" role="img" aria-label="${p}% done"><circle cx="20" cy="20" r="16"/><circle cx="20" cy="20" r="16" pathLength="100" stroke-dasharray="${p} 100"/><text x="20" y="24">${p}</text></svg>`;
export const when = t => t ? new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
export const link = (u, t) => /^https?:\/\//.test(u ?? '') ? `<a href="${esc(u)}" target="_blank" rel="noreferrer noopener">${esc(t || host(u))}</a>` : esc(t);
export async function call(path, body, opt = {}) {
  let r; try { r = await fetch('/api' + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', ...opt.headers }, body: opt.raw ? body : JSON.stringify(body ?? {}) }); } catch { throw new Error('The app is not running. Open it again from your computer.'); }
  const v = await r.json().catch(() => ({})); if (r.status === 401 && path !== '/login') { location.hash = ''; document.body.dataset.locked = '1'; } if (!r.ok) throw new Error(v.error || 'That did not work.'); if (body !== undefined) dispatchEvent(new Event('changed')); return v;
}
let hide; export function toast(t) { const e = $('#toast'); e.textContent = t; e.dataset.on = '1'; clearTimeout(hide); hide = setTimeout(() => delete e.dataset.on, 5200); }
/** Redraws a part of the page, unless someone is typing in it. Keeps open details open. */
export function draw(el, html, force) {
  if (!force && el.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return false;
  if (el._html === html) return false; const open = $$('details[open][data-k]', el).map(d => d.dataset.k), f = el.contains(document.activeElement) ? document.activeElement : null, key = f && [f.dataset.do, f.dataset.id, f.textContent];
  el.innerHTML = html; el._html = html; for (const b of $$('.top .tabs [aria-pressed=true]', el)) b.parentNode.scrollLeft = b.offsetLeft - 90; for (const k of open) $(`details[data-k="${CSS.escape(k)}"]`, el)?.setAttribute('open', ''); if (key) $$('button', el).find(b => b.dataset.do === key[0] && b.dataset.id === key[1] && b.textContent === key[2])?.focus({ preventScroll: true }); return true;
}
/** What an agent is doing right now, from its latest saved step. */
export function status(id) {
  const D = S.data, job = D.jobs.find(j => j.id === D.showing), st = D.steps.filter(s => s.agent === id), w = st.find(s => s.state === 'working'), a = agent(id);
  if (id === 'orchestrator') { const on = job?.state === 'running', q = D.jobs.filter(j => j.state === 'queued').length; return on ? { s: 'working', text: `${job.stage} is working.\n${job.brief || 'Best idea for today'}${q ? `\n${q} more waiting` : ''}` } : { s: job?.state === 'failed' ? 'failed' : 'idle', text: job?.state === 'failed' ? job.error : 'Ready for the next job.' }; }
  if (id === 'publisher') { const sends = D.posts.flatMap(p => p.sends.map(x => ({ ...x, title: p.title }))), go = sends.filter(x => ['sending', 'waiting', 'sent'].includes(x.state)); if (go.length) return { s: 'working', text: go.slice(0, 4).map(x => `${PN[x.platform]}: ${x.title}`).join('\n') }; if (!D.keys.zernio) return { s: 'off', text: D.practice ? 'Practice posts are never published.' : 'Connect Zernio in Connections to post from here.' }; const l = sends.filter(x => x.state === 'published').length; return { s: l ? 'done' : 'idle', text: l ? `${l} live` : 'Ready. I post only what you approve.' }; }
  if (w) { const live = S.live[w.id] ?? {}, t = live.trail ?? w.trail, last = t.at(-1); return { s: 'working', step: w, text: readable(live.text) || (last ? last.tool ? last.note ? `${last.q}. ${last.note}` : `Using a tool. ${last.q}` : last.sites.length ? `Reading ${last.sites.length} pages for "${last.q}"` : `Searching for "${last.q}"` : 'Starting') }; }
  const last = st.sort((a, b) => b.id - a.id)[0], ask = D.asks[id];
  if (ask) return { s: 'you', step: last, text: ask }; if (last?.state === 'failed') return { s: 'failed', step: last, text: last.error }; if (last?.state === 'done') return { s: 'done', step: last, text: last.out?.summary || last.out?.text || 'Done' };
  return { s: 'idle', text: a.job };
}
/** Turns an answer that is still arriving into plain words. */
export const readable = t => { if (!t) return ''; const v = [...String(t).matchAll(/"(?:summary|title|text|say|screen|hook|why|headline|label|value|instagram|youtube|facebook|tiktok|linkedin|x|angle|goal)"\s*:\s*"((?:[^"\\]|\\.)*)/g)].map(m => m[1].replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')); return v.length ? v.slice(-6).join('\n') : /^\s*[{`[]/.test(t) || /"\s*[:,]/.test(t) ? '' : t; };
export const STATE = { working: 'Working', done: 'Done', failed: 'Stopped', off: 'Not connected', you: 'Asks you', idle: 'Ready' };
