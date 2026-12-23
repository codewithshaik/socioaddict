/* The Publisher: sends exactly what was approved, once, and brings the live links back. */
import { join } from 'node:path';
import { now } from './db.js';
import { blockers, clean, digest } from './gate.js';
import { Stop } from './plan.js';
const VIDEO_ONLY = new Set(['youtube', 'tiktok']);
const kind = m => m.type.startsWith('video/') ? 'video' : 'image';
export const pickMedia = l => l.find(m => m.use) ?? l.find(m => kind(m) === 'video') ?? l[0];

/** Which accounts this post can go to, and why the others cannot. */
export function targets(db, post) {
  const m = pickMedia(post.media ?? []);
  return db.all("SELECT * FROM accounts WHERE state='connected' ORDER BY platform,name").map(a => ({ ...a, why: a.platform === 'x' ? 'X charges for every post, so this app does not use it' : !post.captions[a.platform]?.trim() ? 'No caption for this platform' : m && VIDEO_ONLY.has(a.platform) && kind(m) !== 'video' ? 'Needs a video' : null }));
}
export function makePublisher({ db, z, files, emit }) {
  const busy = new Set();
  const load = id => { const r = db.get('SELECT * FROM posts WHERE id=?', id); if (!r) throw new Stop('input', 'That post is gone.'); return { row: r, post: { ...JSON.parse(r.data), practice: !!r.practice } }; };
  const put = (id, post, more = {}) => { const { practice, ...d } = post; db.update('posts', id, { data: JSON.stringify(d), ...more }); emit('post', { id }); };
  const settle = id => { const s = db.all('SELECT state FROM sends WHERE post=?', id).map(x => x.state); if (s.length && s.every(x => x === 'published')) db.update('posts', id, { state: 'published' }); else if (s.some(x => x === 'failed')) db.update('posts', id, { state: 'problem' }); emit('post', { id }); };

  async function send(id) {
    if (busy.has(id)) return; busy.add(id);
    try {
      const { row, post } = load(id), no = blockers(post); if (no.length) throw new Stop('gate', no[0]);
      const rows = db.all("SELECT * FROM sends WHERE post=? AND remote IS NULL AND state!='published'", id); if (!rows.length) return;
      if (Date.now() - Date.parse(post.approval.at) > 23 * 36e5) throw new Stop('gate', 'This approval is a day old. Check your accounts, then approve it again.');
      const m = pickMedia(post.media); db.run("UPDATE sends SET state='sending', error=NULL, updated=? WHERE post=? AND remote IS NULL", now(), id); emit('post', { id });
      if (!m.remote) { m.remote = await z.upload(join(files, m.file), m); put(id, post); }
      const remote = await z.post({ key: `agency-${id}-${Date.parse(post.approval.at)}`, title: post.title, media: [{ type: kind(m), url: m.remote }], targets: rows.map(r => ({ account: r.account, platform: r.platform, caption: post.captions[r.platform] })), extra: post.extra, when: row.planned && Date.parse(row.planned) > Date.now() + 6e4 ? row.planned : null });
      db.run("UPDATE sends SET state='sent', remote=?, updated=? WHERE post=? AND remote IS NULL", remote, now(), id);
      db.update('posts', id, { state: 'sent' }); emit('post', { id });
    } catch (e) { db.run("UPDATE sends SET state='failed', error=?, updated=? WHERE post=? AND remote IS NULL", e.message, now(), id); db.update('posts', id, { state: 'problem' }); emit('post', { id }); }
    finally { busy.delete(id); }
  }
  /** Asks Zernio what really happened. A post only counts as live when the platform gave it back. */
  async function follow() {
    for (const { post: id, remote } of db.all("SELECT DISTINCT s.post, s.remote FROM sends s JOIN posts p ON p.id=s.post WHERE s.remote IS NOT NULL AND s.state='sent' AND (p.planned IS NULL OR p.planned<=?)", now())) {
      try { for (const x of await z.state(remote)) if (['published', 'failed', 'cancelled'].includes(x.state)) db.run('UPDATE sends SET state=?, url=?, error=?, updated=? WHERE post=? AND account=?', x.state === 'published' ? 'published' : 'failed', x.url, x.state === 'published' ? null : x.error ?? 'The platform did not accept it.', now(), id, x.account); settle(id); } catch { /* asked again next time */ }
    }
  }
  return {
    send, follow, load, put,
    approve(id, { accounts, when, extra, by = 'You' }) {
      const { post } = load(id), no = blockers(post, { approval: false }); if (no.length) throw new Stop('gate', no.join(' '));
      if (db.get("SELECT 1 x FROM sends WHERE post=? AND remote IS NOT NULL AND state!='failed'", id)) throw new Stop('gate', 'This post was already sent.');
      if (when && !(Date.parse(when) > Date.now())) throw new Stop('input', 'Choose a time in the future.');
      const ok = targets(db, post).filter(t => !t.why && accounts.includes(t.id)); if (accounts.length !== ok.length) throw new Stop('input', 'One of these accounts cannot take this post.');
      post.extra = { first: clean(extra?.first, 2000).trim(), trial: ['MANUAL', 'SS_PERFORMANCE'].includes(extra?.trial) ? extra.trial : '' }; if (!post.extra.first && !post.extra.trial) delete post.extra; else if (!ok.some(t => t.platform === 'instagram')) throw new Stop('input', 'The first comment and trial reels are for Instagram only.'); if (post.extra?.trial && kind(pickMedia(post.media)) !== 'video') throw new Stop('input', 'A trial reel needs a video. Choose one first.');
      post.approval = { at: now(), digest: digest(post), by }; db.run('DELETE FROM sends WHERE post=?', id);
      for (const t of ok) db.insert('sends', { post: id, account: t.id, platform: t.platform, state: 'waiting', updated: now() });
      put(id, post, { state: 'approved', planned: when ? new Date(when).toISOString() : null });
      return ok.length;
    },
  };
}
