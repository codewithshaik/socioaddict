/* Draws the work as light moving between the agents. A line lights up only when an agent is working or has really handed something on. */
const TAU = Math.PI * 2, rnd = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ h >>> 15, 2246822507) + 0x6d2b79f5 | 0) >>> 0) / 4294967296; };
export function create(cv, still) {
  const g = cv.getContext('2d'); let W = 1, H = 1, R = 1, tall = false, nodes = new Map(), links = [], raf = 0, on = false, last = 0, bursts = [];
  function size() { const r = cv.getBoundingClientRect(); if (!r.width) return; W = r.width; H = r.height; R = Math.min(devicePixelRatio || 1, 2); cv.width = W * R; cv.height = H * R; draw(performance.now() / 1000); }
  /* The two inner points of a curve, along the way the work goes. */
  const ctrl = (a, b, off, l) => { if (l.loop) { const d = tall ? W - 14 : H - 16; return tall ? [d + off, a.y, d + off, b.y] : [a.x, d + off, b.x, d + off]; } const k = .5; return tall ? [a.x + off, a.y + (b.y - a.y) * k, b.x + off, b.y - (b.y - a.y) * k] : [a.x + (b.x - a.x) * k, a.y + off, b.x - (b.x - a.x) * k, b.y + off]; };
  const at = (a, b, c, t) => { const u = 1 - t, q = u * u * u, r = 3 * u * u * t, s = 3 * u * t * t, v = t * t * t; return [q * a.x + r * c[0] + s * c[2] + v * b.x, q * a.y + r * c[1] + s * c[3] + v * b.y]; };
  function draw(t) {
    g.setTransform(R, 0, 0, R, 0, 0); g.clearRect(0, 0, W, H); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; let busy = false;
    for (const l of links) {
      const a = nodes.get(l.a), b = nodes.get(l.b); if (!a || !b) continue; l.v += (l.to - l.v) * (still ? 1 : .08); if (Math.abs(l.to - l.v) > .01) busy = true;
      const n = l.loop ? 3 : l.s.length; g.strokeStyle = b.color;
      for (let i = 0; i < n; i++) { const s = l.s[i], off = s.o * (l.loop ? 5 : 15) + (still ? 0 : Math.sin(t * s.p + s.f) * (1.5 + 5 * l.v)), c = ctrl(a, b, off, l); g.beginPath(); g.moveTo(a.x, a.y); g.bezierCurveTo(c[0], c[1], c[2], c[3], b.x, b.y); if (l.v > .3) { g.globalAlpha = .07 * l.v; g.lineWidth = 7; g.stroke(); } g.globalAlpha = .07 + .5 * l.v * (.5 + s.w * .5); g.lineWidth = .7 + l.v * .7; g.stroke();
        if (l.live && !still) { busy = true; for (let k = 0; k < 2; k++) { const u = (t * (.28 + s.w * .22) + s.f + k * .5) % 1, [x, y] = at(a, b, c, u); g.fillStyle = '#fff'; g.globalAlpha = .95 * Math.sin(u * Math.PI); g.beginPath(); g.arc(x, y, 1.7, 0, TAU); g.fill(); g.fillStyle = b.color; g.globalAlpha *= .3; g.beginPath(); g.arc(x, y, 5.5, 0, TAU); g.fill(); } } }
    }
    bursts = bursts.filter(b => t - b.t < 1.5); for (const x of bursts) { const a = nodes.get(x.a), b = nodes.get(x.b); if (!a || !b) continue; busy = true; const l = links.find(l => l.a === x.a && l.b === x.b) ?? {}, c = ctrl(a, b, 0, l); for (let i = 0; i < 16; i++) { const u = (t - x.t) / 1.3 - i * .016; if (u < 0 || u > 1) continue; const [px, py] = at(a, b, c, u * u * (3 - 2 * u)); g.globalAlpha = (1 - i / 16) * .8; g.fillStyle = i ? b.color : '#fff'; g.beginPath(); g.arc(px, py, 5.5 - i * .28, 0, TAU); g.fill(); } }
    /* One dot for each page the agent has seen in its searches. */
    for (const n of nodes.values()) {
      if (n.on) { busy = true; const p = still ? .5 : (t * .8 + n.f) % 1; g.strokeStyle = n.color; g.globalAlpha = (1 - p) * .7; g.lineWidth = 1.5; g.beginPath(); g.arc(n.x, n.y, n.r + 3 + p * 20, 0, TAU); g.stroke(); const h = g.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r * 2.6); h.addColorStop(0, n.color + '66'); h.addColorStop(1, n.color + '00'); g.globalAlpha = 1; g.fillStyle = h; g.beginPath(); g.arc(n.x, n.y, n.r * 2.6, 0, TAU); g.fill(); }
      for (let i = 0; i < n.dots; i++) { const ring = i % 2, a = i / n.dots * TAU + (still ? 0 : t * (n.on ? .55 : .06) * (ring ? -1 : 1)), d = n.r + 9 + ring * 7; g.fillStyle = n.color; g.globalAlpha = n.on ? .95 : .55; g.beginPath(); g.arc(n.x + Math.cos(a) * d, n.y + Math.sin(a) * d, n.on ? 2 : 1.5, 0, TAU); g.fill(); }
    }
    g.globalAlpha = 1; return busy;
  }
  function loop(ms) { raf = 0; if (!on || document.hidden) return; if (ms - last > 30) { last = ms; if (!draw(ms / 1000)) return; } raf = requestAnimationFrame(loop); }
  const wake = () => { if (on && !raf) raf = requestAnimationFrame(loop); }; document.addEventListener('visibilitychange', wake); new ResizeObserver(() => { size(); wake(); }).observe(cv);
  return {
    /** n: {id, x, y, r, color, on, dots}. l: {a, b, level, live, loop}. */
    set(n, l, up) { tall = up; const f = rnd('n'); nodes = new Map(n.map(x => [x.id, { ...x, f: nodes.get(x.id)?.f ?? f() }])); const old = new Map(links.map(x => [x.a + x.b, x])); links = l.map(x => { const o = old.get(x.a + x.b), q = rnd(x.a + x.b); return { ...x, to: x.level, v: o?.v ?? x.level, s: o?.s ?? Array.from({ length: 4 }, () => ({ o: q() * 2 - 1, p: .4 + q() * .7, f: q() * TAU, w: q() })) }; }); if (!raf) draw(performance.now() / 1000); wake(); },
    send(a, b) { if (!still) bursts.push({ a, b, t: performance.now() / 1000 }); wake(); }, run(v) { on = v; if (v) { size(); wake(); } }, size,
  };
}
