/* Turns one agent's saved work into the branches of the tree. Pure: nothing is added that the agent did not do. */
const norm = u => String(u ?? '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
const host = u => norm(u).split('/')[0], arr = v => Array.isArray(v) ? v : [];
const cut = (s, n = 90) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const SECTION = { ideas: 'Ideas', captions: 'Captions', hooks: 'Hooks', bodies: 'Versions', scenes: 'Scenes', claims: 'Claims', problems: 'Problems found' };

/** True while a search or a tool has not answered yet. */
export const open = t => t.tool ? !t.note && !t.error : !t.sites.length && !t.error;

export function nodes(step, { trail = step.trail, inputs = [] } = {}) {
  const N = [], ids = new Set(), add = (id, p, k, label, o = {}) => { if (!ids.has(id) && N.length < 110) { ids.add(id); N.push({ id, p, k, label: cut(label), full: String(label ?? ''), st: 'ok', ...o }); } return id; };
  const out = step.out, live = step.state === 'working', pages = new Map(); inputs.forEach((x, i) => add('in' + i, null, 'in', x));
  arr(trail).forEach((t, i) => {
    if (t.tool) add('s' + i, 'root', 'branch', t.q, { what: 'Tool', st: live && open(t) ? 'live' : t.error ? 'drop' : 'ok', why: t.error ? `No answer. ${t.note ?? ''}`.trim() : t.note ?? '' });
    else add('s' + i, 'root', 'branch', t.q, { what: 'Search', st: live && open(t) ? 'live' : t.error ? 'drop' : 'ok', why: t.error ? 'The search did not work' : '' });
    for (const s of t.sites) if (!pages.has(norm(s.url))) pages.set(norm(s.url), add('u:' + norm(s.url), 's' + i, 'site', s.title || host(s.url), { url: s.url, sub: host(s.url), st: 'dim' }));
  });
  arr(step.skills).length && add('kit', 'root', 'branch', 'Skills it used', { what: 'Skills' }); arr(step.skills).forEach((x, i) => add('kit' + i, 'kit', 'result', x, { st: 'dim', why: 'A guide this agent had while it worked' }));
  if (!out) return N;
  const mark = (u, st, why = '') => { const n = N.find(x => x.id === pages.get(norm(u))); if (n && (st === 'ok' || n.st !== 'ok')) Object.assign(n, { st, why }); return n; };
  for (const d of arr(out.dropped)) mark(d.url, 'drop', d.why);
  /* A source the search never returned is shown as unconfirmed, never as a page the agent read. */
  const under = (id, label, urls, o = {}) => { const p = urls.map(u => mark(u, 'ok')).find(Boolean); if (p) return add(id, p.id, 'result', label, o); if (!ids.has('other')) add('other', 'root', 'branch', urls[0] && trail?.length ? 'Links not seen in a search' : 'Results', { what: 'Results' }); return add(id, 'other', 'result', label, { ...o, url: urls[0], note: urls[0] && trail?.length ? 'The app did not see this page in a search. Open the link before you rely on it.' : '' }); };
  arr(out.findings).forEach((f, i) => under('f' + i, f.title, [f.url], { why: f.why }));
  for (const [k, name] of Object.entries(SECTION)) {
    const v = out[k]; if (!v || (Array.isArray(v) && !v.length)) continue;
    if (k === 'claims' && trail?.length) { v.forEach((c, i) => under('c' + i, c.text, [c.source], { st: c.ok && c.source ? 'ok' : 'drop', why: c.ok && c.source ? '' : c.fix || 'No source found' })); continue; }
    add(k, 'root', 'branch', name, { what: name });
    const l = Array.isArray(v) ? v : Object.entries(v).map(([a, b]) => ({ title: a, text: b }));
    l.forEach((x, i) => { const id = add(k + i, k, 'result', k === 'captions' ? `${x.title}: ${x.text}` : x.title || x.text || x.line || x.angle || x.screen || x.say, { why: x.why || x.fix || x.reason || (x.score ? `${x.score} of 100` : ''), st: k === 'claims' && !(x.ok && x.source) || k === 'problems' ? 'drop' : out.pick?.title && k === 'ideas' && x.title !== out.pick.title ? 'dim' : 'ok' }); arr(x.scenes).forEach((q, j) => add(id + '-' + j, id, 'result', q.screen || q.say, { why: q.say })); });
  }
  if (out.pick?.title && !arr(out.ideas).some(i => i.title === out.pick.title)) { add('ideas', 'root', 'branch', 'Ideas', { what: 'Ideas' }); add('pick', 'ideas', 'result', out.pick.title, { why: out.pick.angle }); }
  if (out.image) { add('image', 'root', 'branch', 'Image', { what: 'Image' }); [out.image.headline, ...arr(out.image.rows).map(r => `${r.label}: ${r.value}`), out.image.footer].filter(Boolean).forEach((x, i) => add('image' + i, 'image', 'result', x)); }
  if (Number.isInteger(out.hook)) { add('choice', 'root', 'branch', 'Choice', { what: 'Choice' }); add('choice1', 'choice', 'result', `Hook ${out.hook} with version ${out.body}`, { why: out.why }); }
  if (out.text) { add('text', 'root', 'branch', 'Answer', { what: 'Answer' }); out.text.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 14).forEach((x, i) => add('text' + i, 'text', 'result', x)); }
  if (typeof out.pass === 'boolean') { add('verdict', 'root', 'branch', 'Verdict', { what: 'Verdict' }); add('verdict1', 'verdict', 'result', out.pass ? 'Passed' : 'Sent back', { st: out.pass ? 'ok' : 'drop' }); }
  if (step.state === 'done') add('out', null, 'out', out.summary || 'Delivered');
  return N;
}
export const count = n => ({ searches: n.filter(x => x.what === 'Search').length, tools: n.filter(x => x.what === 'Tool').length, pages: n.filter(x => x.k === 'site').length, used: n.filter(x => x.k === 'site' && x.st === 'ok').length, dropped: n.filter(x => x.st === 'drop').length, results: n.filter(x => x.k === 'result' && x.p !== 'kit').length });
