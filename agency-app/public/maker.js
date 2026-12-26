/* Runs in a hidden window. Takes one video at a time from the saved list, records it and hands it back. */
import { S, call } from './core.js'; import { film, image, upload, filmOf } from './media.js';
const say = (step, body = {}) => call('/maker/' + step, body), nap = ms => new Promise(r => setTimeout(r, ms));
await say('open', { key: location.hash.slice(1) });
for (;;) {
  const r = await say('next'); if (r.wait) { await nap(5000); continue; } if (!r.film) break; const f = r.film; let last = 0;
  try {
    S.data = await call('/state'); const p = S.data.posts.find(p => p.id === f.post); if (!p) throw new Error('This post is gone.');
    if (p.image && !p.media.some(m => m.label === 'image' || m.own)) await upload(p.id, await image(p.image), { name: 'image.png', label: 'image' });
    const b = await filmOf(p, f.code, n => { if (Date.now() - last > 1500) { last = Date.now(); say('at', { id: f.id, at: n }).catch(() => {}); } }, true);
    await upload(p.id, b, { name: `${f.code}.${b.type.includes('mp4') ? 'mp4' : 'webm'}`, label: f.code }); await say('done', { id: f.id });
  } catch (e) { await say('done', { id: f.id, error: e.message }); }
}
