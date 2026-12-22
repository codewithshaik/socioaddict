/* Draws the image and records the text video in this browser. Nothing leaves the computer until a post is approved. */
import { S, call } from './core.js';
const W = 1080, X = 84, FONT = (w, s) => `${w} ${s}px Overpass, Arial, sans-serif`;
const wrap = (g, t, w) => { const o = []; let l = ''; for (const q of String(t ?? '').split(/\s+/)) { const n = l ? l + ' ' + q : q; if (l && g.measureText(n).width > w) { o.push(l); l = q; } else l = n; } if (l) o.push(l); return o; };
const skin = () => { const c = /^#[0-9a-f]{6}$/i.test(S.data.brand.color ?? '') ? S.data.brand.color : '#ffd21f', [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return { c, ink: .2126 * r + .7152 * g + .0722 * b > .3 ? '#16181c' : '#ffffff', name: S.data.brand.name?.trim() || '' }; };
const fonts = () => Promise.all([document.fonts.load('800 90px Overpass'), document.fonts.load('600 40px Overpass')]).catch(() => {});
const tag = (g, k, x, y, s = 1) => { if (!k.name) return; g.font = FONT(700, 34 * s); g.fillText(k.name, x, y); };

export async function image(spec) {
  await fonts(); const c = document.createElement('canvas'); c.width = W; c.height = 1350; const g = c.getContext('2d'), k = skin(), w = W - X * 2; g.fillStyle = k.c; g.fillRect(0, 0, W, 1350); g.fillStyle = k.ink; tag(g, k, X, 118);
  let z = 140, h; do { z -= 4; g.font = FONT(900, z); h = wrap(g, spec.headline, w); } while (z > 60 && (h.length * z > 420 || h.some(l => g.measureText(l).width > w)));
  let y = 185 + z * .8; for (const l of h) { g.fillText(l, X, y); y += z; } y += 10 - z * .3;
  const rows = spec.rows, top = y, foot = 1350 - 84, H = Math.max(80, (foot - 78 - top) / Math.max(1, rows.length));
  rows.forEach((r, i) => { const a = top + i * H; g.fillStyle = k.ink; g.globalAlpha = .9; g.fillRect(X, a, w, 4); g.globalAlpha = 1; let s = 62, v, l; do { s -= 2; g.font = FONT(800, s); v = wrap(g, r.value, w * .62); g.font = FONT(600, Math.max(30, s * .62)); l = wrap(g, r.label, w * .33); } while (s > 34 && (v.length * s * 1.08 > H - 34 || l.length * s * .7 > H - 34)); const m = a + H / 2; g.font = FONT(600, Math.max(30, s * .62)); l.forEach((q, j) => g.fillText(q, X, m + (j - (l.length - 1) / 2) * s * .72 + s * .22)); g.font = FONT(800, s); v.forEach((q, j) => g.fillText(q, X + w * .38, m + (j - (v.length - 1) / 2) * s * 1.08 + s * .32)); });
  g.font = FONT(600, 34); wrap(g, spec.footer, w).slice(0, 2).forEach((l, i) => g.fillText(l, X, foot + i * 40)); return new Promise(r => c.toBlob(r, 'image/png'));
}
const FW = 1080, FH = 1920, ease = t => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;
export function plan(scenes) { let at = 0; return scenes.map(s => { const read = String(s.say || s.screen).split(/\s+/).length / 2.7 + .6, d = Math.max(2.2, Math.min(9, Math.max(s.secs ?? 0, read))), o = { ...s, at, d }; at += d; return o; }); }
const say = (g, text, u, w, x, y, look, k) => { const words = text.split(/\s+/), lit = Math.ceil(words.length * u), z = 60; g.font = FONT(800, z); let n = 0; wrap(g, text, w).slice(0, 5).forEach((q, j) => { let at = x; const Y = y + j * z * 1.4; if (look === 2 && n < lit) { g.fillStyle = k.c; g.fillRect(x - 18, Y - z * .98, g.measureText(q).width + 36, z * 1.36); } for (const v of q.split(' ')) { const on = n++ < lit; g.globalAlpha = on ? 1 : .4; if (look === 2 && on) g.fillStyle = k.ink; g.fillText(v, at, Y); at += g.measureText(v + ' ').width; } g.globalAlpha = 1; }); };
/** One moment of a text video. Look 1 is bold colour, look 2 is dark with words in boxes. */
export function frame(g, sc, t, k = skin(), look = 1) {
  const total = sc.at(-1).at + sc.at(-1).d, i = Math.max(0, sc.findLastIndex(s => t >= s.at)), s = sc[i], u = t - s.at, dark = look === 2 || i % 2, bg = dark ? '#16181c' : k.c, ink = dark ? '#ffffff' : k.ink, pad = 96, w = FW - pad * 2;
  if (i && u < .45 && look === 1) { g.fillStyle = dark ? k.c : '#16181c'; g.fillRect(0, 0, FW, FH); g.fillStyle = bg; g.fillRect(0, FH * (1 - ease(u / .45)), FW, FH); } else { g.fillStyle = bg; g.fillRect(0, 0, FW, FH); }
  if (look === 2) { g.fillStyle = k.c; g.fillRect(0, 0, 22, FH * Math.min(1, t / total)); } g.fillStyle = ink; tag(g, k, pad, 250, 1.25); let z = look === 2 ? 170 : 190, l; do { z -= 6; g.font = FONT(900, z); l = wrap(g, s.screen || s.say, w); } while (z > 80 && (l.length * z > 760 || l.some(q => g.measureText(q).width > w)));
  l.forEach((q, j) => { const a = i ? ease((u - .12 - j * .08) / .4) : 1; g.globalAlpha = a; g.fillText(q, pad + (look === 2 ? (1 - a) * -90 : 0), 560 + j * z * 1.02 + (look === 1 ? (1 - a) * 70 : 0)); }); g.globalAlpha = 1;
  if (s.say && s.say !== s.screen) say(g, s.say, Math.min(1, u / (s.d * .8)), w, pad, 1330, look, k); if (look === 1) { g.fillStyle = ink; g.globalAlpha = .25; g.fillRect(pad, 1670, w, 10); g.globalAlpha = 1; g.fillRect(pad, 1670, w * Math.min(1, t / total), 10); } return total;
}
/** One moment of a filmed clip: the picture fills the frame, the words are spread over its length. */
function clipFrame(g, v, scenes, k, look) {
  const s = Math.max(FW / v.videoWidth, FH / v.videoHeight), w = v.videoWidth * s, h = v.videoHeight * s; g.fillStyle = '#000'; g.fillRect(0, 0, FW, FH); g.drawImage(v, (FW - w) / 2, (FH - h) / 2, w, h); const f = v.duration ? v.currentTime / v.duration : 0, words = scenes.map(x => x.say || x.screen).join(' ').split(/\s+/).filter(Boolean); if (!words.length) return;
  const n = Math.min(words.length - 1, Math.floor(f * words.length)), a = Math.floor(n / 6) * 6, part = words.slice(a, a + 6); if (look === 1) { const q = g.createLinearGradient(0, 1100, 0, FH); q.addColorStop(0, '#0000'); q.addColorStop(1, '#000c'); g.fillStyle = q; g.fillRect(0, 1100, FW, FH); } g.fillStyle = '#fff'; say(g, part.join(' '), (n - a + 1) / part.length, FW - 192, 96, 1420, look, k);
}
/** Records one version from its parts. A part is a filmed clip, or text scenes when there is no clip. */
export async function film(parts, look, progress, { voice, tight = false, hidden = false } = {}) {
  const clips = parts.some(p => p.clip) || !!voice, type = (clips ? ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'] : ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']).find(t => window.MediaRecorder?.isTypeSupported(t)), c = document.createElement('canvas'); if (!type || !c.captureStream) throw new Error('This browser cannot record video. Use Safari or Chrome on your Mac.');
  await fonts(); c.width = FW; c.height = FH; const g = c.getContext('2d'), k = skin(), stream = c.captureStream(30); let ac;
  try {
    for (const p of parts) if (p.clip) { const v = p.v = document.createElement('video'); v.src = '/files/' + p.clip; v.playsInline = true; v.preload = 'auto'; await new Promise((ok, no) => { v.oncanplay = ok; v.onerror = () => no(new Error('This browser cannot play one of your clips. Save it as MP4 and add it again.')); }); if (!Number.isFinite(v.duration) || v.duration > 180) throw new Error('Use clips of up to three minutes.'); p.d = v.duration; p.cuts = []; if (tight) { p.cuts = await quiet('/files/' + p.clip, v.duration); p.d -= p.cuts.reduce((s, [a, b]) => s + b - a, 0); } } else { p.sc = plan(p.scenes); if (voice) { let at = 0; ac ??= new AudioContext(); for (const s of p.sc) { const u = voice[words(s)]; if (u) { s.sound = await ac.decodeAudioData(await (await fetch('/files/' + u)).arrayBuffer()); s.d = Math.max(1.6, s.sound.duration + .45); } s.at = at; at += s.d; } } p.d = p.sc.at(-1).at + p.sc.at(-1).d; }
    let out; if (clips) { ac ??= new AudioContext(); await ac.resume(); out = ac.createMediaStreamDestination(); for (const p of parts) if (p.v) ac.createMediaElementSource(p.v).connect(out); stream.addTrack(out.stream.getAudioTracks()[0]); }
    const total = parts.reduce((s, p) => s + p.d, 0), draw = (p, t) => p.v ? clipFrame(g, p.v, p.scenes, k, look) : frame(g, p.sc, t, k, look); draw(parts[0], 0);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }), got = []; rec.ondataavailable = e => e.data.size && got.push(e.data); const done = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = () => no(new Error('The recording stopped.')); }); rec.start(1000); let past = 0, hid = false;
    for (const p of parts) { if (p.v) { const c = p.cuts[0]; if (c && c[0] <= 0) await jump(p.v, p.cuts.shift()[1]); await p.v.play(); } else for (const s of p.sc) if (s.sound) { const n = ac.createBufferSource(); n.buffer = s.sound; n.connect(out); n.start(ac.currentTime + s.at + .1); } let lost = 0, busy = false; const t0 = performance.now(); await new Promise(ok => { const go = async () => { hid ||= document.hidden && !hidden; if (p.v && !busy && p.cuts.length && p.v.currentTime >= p.cuts[0][0]) { const [a, b] = p.cuts.shift(); lost += b - a; busy = true; rec.pause(); p.v.pause(); if (b >= p.v.duration - .05) { rec.resume(); return ok(); } await jump(p.v, b); await p.v.play(); rec.resume(); busy = false; } const t = p.v ? p.v.currentTime : (performance.now() - t0) / 1000; draw(p, Math.min(t, p.d)); progress?.(Math.min(99, Math.round((past + t - lost) / total * 100))); hid || (p.v ? p.v.ended : t >= p.d) ? ok() : setTimeout(go, 33); }; go(); }); p.v?.pause(); past += p.d; if (hid) break; }
    rec.stop(); await done; if (hid) throw new Error('Keep this window in front while videos are made, then try again.'); return new Blob(got, { type: type.split(';')[0] });
  } finally { ac?.close(); stream.getTracks().forEach(t => t.stop()); }
}
const words = s => String(s.say || s.screen).slice(0, 600).replace(/\s+/g, ' ').trim(), jump = (v, t) => new Promise(ok => { v.addEventListener('seeked', ok, { once: true }); v.currentTime = t; });
/** The quiet stretches of a clip, longer than most pauses for breath. Quiet means far below this clip's own speech. */
export function stretches(level, step, end, { min = .7, keep = .15 } = {}) {
  const loud = [...level].sort((a, b) => a - b)[Math.floor(level.length * .9)] ?? 0; if (loud < .004) return []; const line = Math.max(.002, loud * .12), out = []; let from = null;
  for (let i = 0; i <= level.length; i++) { const q = i < level.length && level[i] < line; if (q && from == null) from = i; if (!q && from != null) { const a = from * step, b = i === level.length ? end : i * step; if (b - a >= min) out.push([from ? a + keep : 0, i === level.length ? end : b - keep]); from = null; } } return out;
}
async function quiet(url, end) {
  let b; const ac = new AudioContext(); try { b = await ac.decodeAudioData(await (await fetch(url)).arrayBuffer()); } catch { return []; } finally { ac.close(); }
  const d = b.getChannelData(0), n = Math.round(b.sampleRate * .02), level = []; for (let i = 0; i + n <= d.length; i += n) { let s = 0; for (let k = i; k < i + n; k++) s += d[k] * d[k]; level.push(Math.sqrt(s / n)); } return stretches(level, .02, end);
}
/** The three parts of one version. The cut that the Video editor timed is used for the version they chose. */
export const partsOf = (p, h, b, last) => { const v = p.video, own = Object.keys(p.clips ?? {}).length; if (!own && !last && h === v.hook && b === v.body) return [{ scenes: p.scenes }]; const s = v.bodies[b - 1].scenes; return [['H' + h, [v.hooks[h - 1]]], ['B' + b, last ? [s.at(-1), ...s.slice(0, -1)] : s], ['C', [v.cta]]].map(([k, l]) => ({ scenes: l.filter(s => s?.say || s?.screen), clip: p.clips?.[k]?.file })).filter(x => x.scenes.length || x.clip); };
/** The words a voice has to say for these versions. Filmed parts keep their own sound. */
export const linesOf = (p, codes) => [...new Set(codes.flatMap(c => { const [, h, b, t] = /H(\d)B(\d)-T(\d)/.exec(c).map(Number); return partsOf(p, h, b, t === 3).filter(x => !x.clip).flatMap(x => x.scenes.map(words)); }).filter(Boolean))];
/** Records one version of a post, with the voice and the tight cut the owner chose. */
export async function filmOf(p, code, progress, hidden) {
  const [, h, b, t] = /H(\d)B(\d)-T(\d)/.exec(code).map(Number), o = S.data.film ?? {}, l = o.voice && S.data.keys.voice ? linesOf(p, [code]) : []; let voice = null; if (l.length) voice = Object.fromEntries((await call('/voice', { voice: o.voice.id, lines: l })).files.map(x => [x.text, x.file]));
  return film(partsOf(p, h, b, t === 3), t === 3 ? 1 : t, progress, { voice, tight: o.tight, hidden });
}
export const upload = (post, blob, { name, label = '', own = false, slot = '' }) => fetch(`/api/posts/${post}/file`, { method: 'POST', headers: { 'content-type': blob.type, 'x-name': encodeURIComponent(name), 'x-label': encodeURIComponent(label), ...(slot ? { 'x-slot': slot } : {}), ...(own ? {} : { 'x-made-by-app': '1' }) }, body: blob }).then(async r => { const v = await r.json(); if (!r.ok) throw new Error(v.error); return v; });
