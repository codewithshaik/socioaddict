/* A turning globe of dots. Marks: [{lon,lat,size,color,tip}] */
import { still } from './core.js'; import { hint } from './draw.js';
export async function globe(canvas) {
  const { dots, places } = await (await fetch('/vendor/world.json')).json(), R = Math.PI / 180; let marks = [], on = false, lon = 75, lat = 18, drag = null, raf = 0, spots = [];
  const pts = []; for (let i = 0; i < dots.length; i += 2) { const a = dots[i] * R, b = dots[i + 1] * R; pts.push(Math.cos(b) * Math.sin(a), Math.sin(b), Math.cos(b) * Math.cos(a)); }
  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(2, devicePixelRatio); if (!w) return; if (canvas.width !== Math.round(w * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
    const g = canvas.getContext('2d'), r = Math.min(w, h) * .45, cx = w / 2, cy = h / 2, a = -lon * R, b = lat * R, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), to = (x, y, z) => { const X = x * ca + z * sa, Z = z * ca - x * sa; return [cx + X * r, cy - (y * cb - Z * sb) * r, y * sb + Z * cb]; };
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); const q = g.createRadialGradient(cx - r * .3, cy - r * .4, r * .1, cx, cy, r); q.addColorStop(0, '#1b3a28'); q.addColorStop(1, '#07100b'); g.fillStyle = q; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.strokeStyle = '#5dde8b55'; g.stroke();
    g.fillStyle = '#6fe39a'; const s = Math.max(1.1, r / 170); for (let i = 0; i < pts.length; i += 3) { const [x, y, z] = to(pts[i], pts[i + 1], pts[i + 2]); if (z > 0) { g.globalAlpha = .18 + z * .6; g.fillRect(x - s / 2, y - s / 2, s, s); } } g.globalAlpha = 1; spots = [];
    for (const m of marks) { const u = m.lon * R, v = m.lat * R, [x, y, z] = to(Math.cos(v) * Math.sin(u), Math.sin(v), Math.cos(v) * Math.cos(u)); if (z < .05) continue; g.fillStyle = m.color; g.globalAlpha = .28; g.beginPath(); g.arc(x, y, m.size + 6, 0, 7); g.fill(); g.globalAlpha = 1; g.beginPath(); g.arc(x, y, m.size, 0, 7); g.fill(); spots.push([x, y, m]); }
  }
  let last = 0; const loop = t => { if (!on) return; raf = requestAnimationFrame(loop); if (t - last < 33) return; last = t; if (!drag && !still) lon += .12; draw(); };
  canvas.onpointerdown = e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); }; canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
  canvas.onpointermove = e => { if (drag) { lon -= (e.clientX - drag[0]) * .35; lat = Math.max(-60, Math.min(60, lat + (e.clientY - drag[1]) * .3)); drag = [e.clientX, e.clientY]; if (still) draw(); } const b = canvas.getBoundingClientRect(), s = spots.find(([x, y, m]) => Math.hypot(x - e.clientX + b.x, y - e.clientY + b.y) < m.size + 9); setTimeout(() => s && hint(e, s[2].tip)); };
  return { places, set(m) { marks = m; draw(); }, run(v) { if (v === on) return; on = v; cancelAnimationFrame(raf); if (on) raf = requestAnimationFrame(loop); } };
}
