/* Shared drawing: pan and zoom for the maps, and the round graphs. */
import { $, esc } from './core.js';
const tip = () => $('#tip');
export function hint(e, html) { const t = tip(); if (!html) { t.hidden = true; return; } t.hidden = false; t.innerHTML = html; const w = t.offsetWidth, h = t.offsetHeight; t.style.transform = `translate(${Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2))}px,${e.clientY - h - 16 < 8 ? e.clientY + 18 : e.clientY - h - 16}px)`; }
/** data-tip on any mark shows its words on hover, focus or tap. */
for (const n of ['pointermove', 'pointerdown', 'focusin']) document.addEventListener(n, e => { const m = e.target.closest?.('[data-tip]'); if (!m) return hint(); const b = m.getBoundingClientRect(); hint(n === 'focusin' ? { clientX: b.x + b.width / 2, clientY: b.y } : e, m.dataset.tip.split('\n').map((l, i) => i ? esc(l) : `<b>${esc(l)}</b>`).join('<br>')); });
document.addEventListener('scroll', () => hint(), true);
const kept = {};
/** Drag to move, wheel or pinch to zoom. The view is kept when the drawing is refreshed. */
export function pan(svg, key, box, { free = () => true } = {}) {
  const v = kept[key] ??= [...box], set = () => svg.setAttribute('viewBox', v.join(' ')), P = new Map(); let d0 = 0; set();
  const at = e => { const r = svg.getBoundingClientRect(), s = Math.max(v[2] / r.width, v[3] / r.height); return [v[0] + v[2] / 2 + (e.clientX - r.x - r.width / 2) * s, v[1] + v[3] / 2 + (e.clientY - r.y - r.height / 2) * s, s]; };
  const zoom = (f, x = v[0] + v[2] / 2, y = v[1] + v[3] / 2) => { f = Math.max(box[2] / 8 / v[2], Math.min(box[2] * 2.5 / v[2], f)); v[0] = x - (x - v[0]) * f; v[1] = y - (y - v[1]) * f; v[2] *= f; v[3] *= f; set(); };
  svg.onwheel = e => { e.preventDefault(); const [x, y] = at(e); zoom(Math.exp(e.deltaY * (e.ctrlKey ? .01 : .0015)), x, y); };
  svg.onpointerdown = e => { if (!free(e)) return; P.set(e.pointerId, e); };
  svg.onpointermove = e => { const o = P.get(e.pointerId); if (!o) return; const s = at(e)[2]; if (P.size === 1) { if (!o.moved && Math.hypot(e.clientX - o.clientX, e.clientY - o.clientY) < 5) return; if (!o.moved) svg.setPointerCapture(e.pointerId); v[0] -= (e.clientX - o.clientX) * s; v[1] -= (e.clientY - o.clientY) * s; set(); } P.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY, moved: true }); if (P.size === 2) { const [a, b] = [...P.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (d0) zoom(d0 / d); d0 = d; } };
  svg.onpointerup = svg.onpointercancel = e => { P.delete(e.pointerId); d0 = 0; };
  return { zoom, at, home: () => { v.splice(0, 4, ...box); set(); } };
}
export const polar = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
export const f1 = n => Math.round(n * 10) / 10;
/** A hub with branches and leaves, used by Skills and Creators. */
export function star(center, groups) {
  const n = groups.length, o = []; groups.forEach((g, i) => { const a = -Math.PI / 2 + i / n * Math.PI * 2, [x, y] = polar(g.r ?? 200, a), k = g.leaves?.length ?? 0, span = Math.min(1.5, Math.PI * 2 / n * 1.0);
    o.push(`<path class="wire" d="M0 0L${f1(x)} ${f1(y)}"/>`); (g.leaves ?? []).forEach((l, j) => { const b = a + (k > 1 ? (j / (k - 1) - .5) * span : 0), [u, v] = polar(330 + (j % 2) * 26, b); o.push(`<path class="wire" d="M${f1(x)} ${f1(y)}Q${f1((x + u) / 2 + x * .1)} ${f1((y + v) / 2 + y * .1)} ${f1(u)} ${f1(v)}"/><circle class="leaf" cx="${f1(u)}" cy="${f1(v)}" r="6" tabindex="0" data-tip="${esc(l.t ?? l)}" ${l.c ? `style="fill:${l.c}"` : ''}/>`); });
    o.push(`<g class="hub" ${g.attr ?? ''} tabindex="0" role="button" data-tip="${esc(g.tip ?? g.name)}"><circle cx="${f1(x)}" cy="${f1(y)}" r="${g.size ?? 15}" style="fill:${g.color}"/><text x="${f1(x)}" y="${f1(y + (g.size ?? 15) + 20)}">${esc(g.name)}</text></g>`); });
  return `${o.join('')}<circle class="core" r="26"/><text class="big" y="52">${esc(center)}</text>`;
}
/** A stepped funnel. The numbers above it are the same values, so the shape is never the only way to read them. */
export function funnel(list, fmt) {
  const w = 1000, h = 190, c = w / list.length, max = Math.max(1, ...list.map(x => x.n)), y = v => h - v / max * (h - 14); return `<div class="funnel"><div class="cols">${list.map(x => `<div><span>${esc(x.name)}</span><b>${x.n}</b><small>${fmt ? esc(fmt(x)) : ''}</small></div>`).join('')}</div><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${list.map((x, i) => { const nx = list[i + 1]?.n ?? x.n, a = i * c; return `<path d="M${a} ${h}V${y(x.n)}H${a + c * .62}L${a + c - 2} ${y(nx)}V${h}z" opacity="${1 - i * .13}"/>`; }).join('')}</svg></div>`;
}
/** Stacked bars for each day. series: [{name,color,v:[…]}] */
export function bars(cols, series, { h = 170, fmt = v => v, every } = {}) {
  const max = Math.max(1, ...cols.map((_, i) => series.reduce((s, x) => s + (x.v[i] ?? 0), 0))), w = innerWidth < 760 ? 380 : 700, c = w / cols.length, nth = every ?? Math.ceil(cols.length * 46 / w), bw = Math.min(26, c * .62); return `<svg class="bars" viewBox="0 0 ${w} ${h + 24}" role="img" aria-label="${esc(series.map(s => s.name).join(', '))} by day">${cols.map((l, i) => { let y = h; const x = i * c + (c - bw) / 2, all = series.filter(s => s.v[i]); return `<g data-tip="${esc(`${l}\n${all.map(s => `${s.name}: ${fmt(s.v[i])}`).join('\n') || 'Nothing'}`)}" tabindex="0"><rect x="${f1(i * c)}" width="${f1(c)}" height="${h}" fill="transparent"/>${all.map((s, k) => { const hh = Math.max(3, s.v[i] / max * (h - 8)); y -= hh; const top = k === all.length - 1; return `<path fill="${s.color}" d="M${f1(x)} ${f1(y + hh - (k ? 2 : 0))}V${f1(y + (top ? 4 : 0))}${top ? `q0-4 4-4h${f1(bw - 8)}q4 0 4 4` : `h${f1(bw)}`}V${f1(y + hh - (k ? 2 : 0))}z"/>`; }).join('')}</g>${(cols.length - 1 - i) % nth === 0 ? `<text x="${f1(i * c + (every ? 0 : c / 2))}" y="${h + 18}">${esc(l)}</text>` : ''}`; }).join('')}</svg>${series.length > 1 ? `<p class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</p>` : ''}`;
}
