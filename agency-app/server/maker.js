/* Makes videos while nobody is looking: a hidden browser window on this computer opens the app's own maker page and works through a saved list. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { now } from './db.js';
const fail = (status, m) => { throw Object.assign(new Error(m), { status }); };
const MAC = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'].flatMap(n => [`/Applications/${n}.app/Contents/MacOS/${n}`, `${process.env.HOME}/Applications/${n}.app/Contents/MacOS/${n}`]);
export function browser() { const l = [process.env.AGENCY_BROWSER, ...(process.platform === 'darwin' ? MAC : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'])]; return l.find(p => p && existsSync(p)) ?? null; }

export function makeMaker({ db, emit, dir, port, getPost, editable, find = browser, quiet = 45e3 }) {
  let child = null, key = '', seen = 0, tries = 0, closed = false, pause = 0; const waiting = () => db.get("SELECT COUNT(*) n FROM films WHERE state='waiting'").n;
  const stop = () => { const c = child; child = null; key = ''; if (!c) return; try { process.kill(process.platform === 'win32' ? c.pid : -c.pid, 'SIGTERM'); } catch { /* already gone */ } setTimeout(() => { try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ } }, 3000).unref(); };
  const again = why => { for (const f of db.all("SELECT * FROM films WHERE state='working'")) db.update('films', f.id, f.tries >= 2 ? { state: 'failed', error: why, ended: now() } : { state: 'waiting', at: 0 }); emit('films'); };
  function start() {
    const b = find(); if (!b || child || closed) return; const profile = join(dir, 'maker'); mkdirSync(profile, { recursive: true, mode: 0o700 }); key = randomBytes(24).toString('hex'); seen = Date.now();
    const c = child = spawn(b, ['--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--window-size=1200,900', ...(process.env.AGENCY_BROWSER_ARGS ?? '').split(' ').filter(Boolean), `http://127.0.0.1:${port()}/maker.html#${key}`], { stdio: 'ignore', detached: true });
    const gone = () => { if (child === c) { child = null; key = ''; again('The hidden browser closed twice while making this video.'); if (++tries >= 3) pause = Date.now() + 10 * 6e4; } }; c.on('error', gone); c.on('exit', gone);
  }
  const row = id => db.get('SELECT * FROM films WHERE id=?', id) ?? fail(404, 'That video is not in the list.'), CODE = /^H[1-5]B[1-4]-T[123]$/;
  const add = (post, code) => { if (db.get("SELECT 1 x FROM films WHERE post=? AND code=? AND state IN ('waiting','working')", post, code)) return; db.insert('films', { post, code, state: 'waiting', created: now() }); };
  return {
    ok: k => !!key && k === key, can: () => !!find(), stop,
    view: () => ({ maker: { can: !!find(), auto: db.setting('makerAuto', false) }, films: db.all('SELECT * FROM films ORDER BY id DESC LIMIT 80'), film: db.setting('film', { voice: null, tight: false }) }),
    api: {
      'POST /api/films': (_, b) => { if (!find()) fail(409, 'This needs Google Chrome, Edge or Brave on the computer that runs the app.'); const r = getPost(+b.post); editable(r); const p = JSON.parse(r.data), l = (Array.isArray(b.codes) ? b.codes : []).slice(0, 60); if (!l.length || !l.every(c => CODE.test(c) && +c[1] <= (p.video?.hooks.length ?? 0) && +c[3] <= p.video.bodies.length)) fail(400, 'Choose a version of this post.'); for (const c of l) add(r.id, c); pause = 0; emit('films'); setImmediate(tick); },
      'POST /api/films/:id': (id, b) => { const f = row(id); if (b.gone) { db.run('DELETE FROM films WHERE id=?', id); if (f.state === 'working') { stop(); again(''); } } if (b.again && f.state === 'failed') db.update('films', id, { state: 'waiting', tries: 0, error: null, at: 0 }); pause = 0; emit('films'); setImmediate(tick); },
      'POST /api/film': (_, b) => { const v = b.voice && /^[A-Za-z0-9]{10,40}$/.test(b.voice.id ?? '') ? { id: b.voice.id, name: String(b.voice.name ?? '').slice(0, 80) } : null; db.save('film', { voice: v, tight: b.tight === true }); emit('settings'); },
      'POST /api/maker': (_, b) => { db.save('makerAuto', b.auto === true); emit('settings'); setImmediate(tick); },
    },
    /* Only the hidden window calls these, with the key it was opened with. */
    work: {
      next() { seen = Date.now(); const f = db.get("SELECT * FROM films WHERE state='waiting' ORDER BY id LIMIT 1"); if (!f) { setTimeout(stop, 200).unref(); return { film: null }; } const p = db.get('SELECT state FROM posts WHERE id=?', f.post); if (p?.state !== 'desk') { if (p?.state === 'checking') return { wait: true }; db.update('films', f.id, { state: 'failed', error: p ? 'This post is already approved, so its video stays as it is.' : 'This post is gone.', ended: now() }); emit('films'); return this.next(); } db.update('films', f.id, { state: 'working', at: 0, tries: f.tries + 1 }); emit('films'); return { film: { ...f, state: 'working' } }; },
      at(b) { seen = Date.now(); const f = row(+b.id); if (f.state !== 'working') return { stop: true }; db.update('films', f.id, { at: Math.max(0, Math.min(99, Math.round(+b.at) || 0)) }); emit('films'); },
      done(b) { seen = Date.now(); tries = 0; const f = row(+b.id); db.update('films', f.id, b.error ? { state: 'failed', error: String(b.error).slice(0, 300), ended: now() } : { state: 'done', at: 100, ended: now() }); emit('films'); },
    },
    tick,
    resume: () => again('The app closed while this video was being made.'), close() { closed = true; stop(); },
  };
  /** Opens the window when there is work, closes it when it hangs, and lists new posts when the owner asked for that. */
  function tick() {
    if (closed) return; if (db.setting('makerAuto', false) && find()) for (const r of db.all("SELECT id,data FROM posts WHERE state='desk' ORDER BY id DESC LIMIT 10")) { const p = JSON.parse(r.data); if (p.video && !p.media.some(m => m.own || m.type.startsWith('video/')) && !db.get('SELECT 1 x FROM films WHERE post=?', r.id)) add(r.id, `H${p.video.hook}B${p.video.body}-T1`); }
    if (child && Date.now() - seen > quiet) { stop(); again('The hidden browser stopped answering.'); } if (!child && waiting() && Date.now() > pause) start();
  }
}
