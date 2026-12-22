/* Posting and results through Zernio's API v2. Field names were read from docs.zernio.com/v2 on 22 December 2026.
   This has not been run against a real account yet. The list of calls follows FounderOS (Apache-2.0), see NOTICE. */
import { openAsBlob } from 'node:fs';
import { Stop } from './claude.js';
const NAME = { twitter: 'x' }, BACK = { x: 'twitter' };
const https = u => /^https:\/\//.test(u ?? '') ? u : null;
const wait = ms => new Promise(r => setTimeout(r, ms));

export function makeZernio({ key, base = 'https://api.zernio.com/v2', fetch: f = fetch }) {
  async function call(method, path, { body, headers, tries = 3 } = {}) {
    const k = key(); if (!k) throw new Stop('zernio', 'Connect Zernio in Settings first.');
    for (let n = 1; ; n++) {
      let r;
      try { r = await f(base + path, { method, headers: { authorization: `Bearer ${k}`, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60e3) }); }
      catch { if (n < tries) { await wait(800 * n); continue; } throw new Stop('offline', 'Could not reach Zernio.'); }
      const b = await r.json().catch(() => ({}));
      if (r.ok) return b;
      if ((r.status === 429 || r.status >= 500) && n < tries) { await wait(Math.min(30, +r.headers.get('retry-after') || n * 2) * 1000); continue; }
      const e = new Stop('zernio', r.status === 401 ? 'Zernio did not accept the key. Check it in Settings.' : `Zernio: ${String(b.error?.message ?? b.error ?? 'error ' + r.status).slice(0, 300)}`);
      e.status = r.status; throw e;
    }
  }
  async function pages(path) { const out = []; let cursor; do { const r = await call('GET', path + (cursor ? (path.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(cursor) : '')); out.push(...(r.data ?? [])); cursor = r.pagination?.nextCursor; } while (cursor && out.length < 2000); return out; }
  const one = r => r.data ?? r.post ?? r;
  return {
    async accounts() { return (await pages('/accounts?limit=100')).map(a => ({ id: String(a.id), platform: NAME[a.platform] ?? a.platform, name: a.displayName || a.username || a.platform, state: a.status ?? 'connected' })); },
    async upload(file, { name, type, size }) {
      const u = one(await call('POST', '/media/uploads', { body: { filename: name, contentType: type, size } }));
      if (!/^https:\/\//.test(u.uploadUrl ?? '')) throw new Stop('zernio', 'Zernio did not give an upload address.');
      const r = await f(u.uploadUrl, { method: 'PUT', headers: { 'content-type': type }, body: await openAsBlob(file, { type }), signal: AbortSignal.timeout(15 * 60e3) });
      if (!r.ok) throw new Stop('zernio', `The file did not upload (error ${r.status}).`);
      return one(await call('POST', `/media/uploads/${encodeURIComponent(u.id)}/complete`)).url ?? u.url;
    },
    /** One approved post to many accounts. The same key can be sent twice without posting twice. */
    async post({ key: idem, title, media, targets, when, extra }) {
      const r = one(await call('POST', '/posts', { headers: { 'idempotency-key': idem }, body: {
        title, content: targets[0].caption, mediaItems: media,
        platforms: targets.map(t => ({ platform: BACK[t.platform] ?? t.platform, accountId: t.account, customContent: t.caption, ...(t.platform === 'youtube' ? { platformOptions: { title: t.caption.split('\n')[0].slice(0, 100), visibility: 'public', madeForKids: false } } : t.platform === 'instagram' && (extra?.first || extra?.trial) ? { platformOptions: { ...(extra.first ? { firstComment: extra.first } : {}), ...(extra.trial && media[0]?.type === 'video' ? { trialParams: { graduationStrategy: extra.trial } } : {}) } } : {}) })),
        ...(when ? { scheduledFor: when } : { publishNow: true }) } }));
      const id = r.id ?? r.postId; if (!id) throw new Stop('zernio', 'Zernio took the post but gave no number for it. Check Zernio before trying again.');
      return String(id);
    },
    async state(id) { const p = one(await call('GET', `/posts/${encodeURIComponent(id)}`)); return (p.platforms ?? []).map(x => ({ account: String(x.accountId?.id ?? x.accountId), state: x.status, url: /^https:\/\//.test(x.platformPostUrl ?? '') ? x.platformPostUrl : null, error: x.error?.message ?? x.errorMessage ?? null })); },
    days: (ids, from, to) => pages(`/metrics/accounts?accountId=${ids.map(encodeURIComponent).join()}&metrics=followers,views,reach,likes,comments,shares,saves&granularity=day&attribution=received&fromDate=${from}&toDate=${to}&limit=100`),
    posts: (ids, from, to) => pages(`/metrics/posts?accountId=${ids.map(encodeURIComponent).join()}&include=post&fromDate=${from}&toDate=${to}&limit=100`),
    /* Comments and messages. Field names were read from the same pages on the same day. */
    commented: async since => (await pages(`/comments/posts?limit=100&minComments=1&sort=created-desc&since=${encodeURIComponent(since)}`)).filter(p => !p.isAd).map(p => ({ id: String(p.id), account: String(p.accountId), platform: NAME[p.platform] ?? p.platform, title: String(p.content ?? '').split('\n')[0], url: https(p.permalink) })),
    comments: async (account, post) => (await pages(`/comments?limit=100&accountId=${encodeURIComponent(account)}&postId=${encodeURIComponent(post)}`)).map(c => ({ id: String(c.id), who: c.from?.name || c.from?.username || 'Someone', own: c.from?.isOwner === true, text: String(c.message ?? ''), at: c.createdTime ?? new Date().toISOString(), url: https(c.url), answered: (c.replies ?? []).some(r => r.from?.isOwner) })),
    conversations: async () => (await pages('/conversations?limit=100&include=unreadCount')).map(c => ({ id: String(c.id), account: String(c.accountId), platform: NAME[c.platform] ?? c.platform, who: c.participantName || c.participantUsername || 'Someone', text: String(c.lastMessage ?? ''), at: c.updatedAt ?? c.updatedTime ?? new Date().toISOString(), url: https(c.url), unread: (c.unreadCount ?? 0) > 0 })),
    messages: async id => ((await call('GET', `/conversations/${encodeURIComponent(id)}/messages?limit=50&sort=sent-desc`)).data ?? []).map(m => ({ mine: m.direction === 'outgoing', text: String(m.message ?? m.text ?? m.content ?? ''), at: m.sentAt ?? m.createdAt ?? null })),
    replyComment: (id, text, key) => call('POST', `/comments/${encodeURIComponent(id)}/replies`, { headers: { 'idempotency-key': key }, body: { text } }),
    sendMessage: (id, text, key) => call('POST', '/messages', { headers: { 'idempotency-key': key }, body: { conversationId: id, message: text } }),
    audience: id => pages(`/metrics/insights?accountId=${encodeURIComponent(id)}&groupBy=demographic`),
  };
}
