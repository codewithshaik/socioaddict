/* Voice-over through the owner's own ElevenLabs account. Every line is kept, so the same words are never paid for twice. */
import { createHash } from 'node:crypto';
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clean } from './gate.js';
const fail = (status, m) => { throw Object.assign(new Error(m), { status }); };
const MODEL = 'eleven_multilingual_v2';

export function makeVoice({ db, files, secrets, saveSecret, emit, practice, fetch: f = fetch }) {
  let list = null; const key = () => practice ? '' : secrets().voice, busy = new Map();
  async function get(path, init = {}, k = key()) {
    if (!k) fail(409, 'Connect ElevenLabs in Connections first.'); let r; try { r = await f('https://api.elevenlabs.io' + path, { ...init, headers: { 'xi-api-key': k, ...init.headers }, signal: AbortSignal.timeout(90e3) }); } catch { fail(502, 'ElevenLabs did not answer. Try again in a minute.'); }
    if (r.ok) return r; const v = await r.json().catch(() => ({})), s = v.detail?.status ?? ''; fail(502, r.status === 401 && /quota/.test(s) ? 'Your ElevenLabs credits for this month are used up.' : r.status === 401 ? /permission/.test(s) ? 'This ElevenLabs key may not do this. Turn on Text to Speech, Voices and User for it.' : 'ElevenLabs did not accept the key.' : r.status === 429 ? 'ElevenLabs is busy. Try again in a minute.' : `ElevenLabs returned an error (${r.status}).`);
  }
  async function look(k) {
    const [v, s] = await Promise.all([get('/v2/voices?page_size=100', {}, k).then(r => r.json()), get('/v1/user/subscription', {}, k).then(r => r.json())]);
    return { at: Date.now(), tier: String(s.tier ?? ''), left: Math.max(0, (s.character_limit ?? 0) - (s.character_count ?? 0)), voices: (v.voices ?? []).map(x => ({ id: x.voice_id, name: clean(x.name, 80), about: clean(Object.values(x.labels ?? {}).slice(0, 4).join(', '), 120) })) };
  }
  const name = (voice, text) => createHash('sha256').update([voice, MODEL, text].join('\n')).digest('hex').slice(0, 36) + '.mp3', words = t => clean(t, 600).replace(/\s+/g, ' ').trim();
  const lines = b => { const l = [...new Set((Array.isArray(b.lines) ? b.lines : []).map(words).filter(Boolean))]; if (!l.length || l.length > 60) fail(400, 'There is nothing to say in this video.'); return l; };
  const voiceOf = b => /^[A-Za-z0-9]{10,40}$/.test(b.voice ?? '') ? b.voice : fail(400, 'Choose a voice first.');
  async function make(voice, text) {
    const file = name(voice, text), to = join(files, file); if (existsSync(to)) return file; if (busy.has(file)) return busy.get(file);
    const p = (async () => { const r = await get(`/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, model_id: MODEL }) }), b = Buffer.from(await r.arrayBuffer()); if (b.length < 200 || !(b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0))) fail(502, 'ElevenLabs sent no sound.'); writeFileSync(to + '.part', b, { mode: 0o600 }); renameSync(to + '.part', to); return file; })().finally(() => busy.delete(file)); busy.set(file, p); return p;
  }
  return {
    on: () => !!key(),
    async connect(k) { if (k && !/^[\w-]{20,200}$/.test(k)) fail(400, 'That does not look like an ElevenLabs key.'); if (k) list = await look(k); else list = null; saveSecret('voice', k); if (!k) db.save('film', { ...db.setting('film', {}), voice: null }); },
    api: {
      'GET /api/voices': async () => { if (!list || Date.now() - list.at > 6e4) list = await look(); return { ...list, free: list.tier === 'free' }; },
      'POST /api/voice/count': (_, b) => { const v = voiceOf(b), l = lines(b).filter(t => !existsSync(join(files, name(v, t)))); return { lines: l.length, characters: l.reduce((s, t) => s + t.length, 0) }; },
      /* Uses the owner's credits, so it runs only for videos the owner asked for. */
      'POST /api/voice': async (_, b) => {
        const v = voiceOf(b), l = lines(b), need = l.filter(t => !existsSync(join(files, name(v, t)))).reduce((s, t) => s + t.length, 0);
        if (need) { list = await look(); if (list.tier === 'free') fail(409, 'Voices made on the free ElevenLabs plan may not be used for business. Move to a paid plan there first.'); if (list.left < need) fail(409, `This needs ${need} ElevenLabs credits and ${list.left} are left.`); }
        const out = []; for (const t of l) out.push({ text: t, file: await make(v, t) }); if (need) list = null; return { files: out };
      },
    },
  };
}
