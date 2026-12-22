/* Meta, read only: the owner's ad numbers each day, and public numbers of Instagram creators. */
import { clean } from './gate.js';
import { now, today } from './db.js';
const fail = (status, m) => { throw Object.assign(new Error(m), { status }); };
const V = 'v25.0', num = v => v == null || v === '' ? null : Number.isFinite(+v) ? +v : null, act = (l, ...names) => { for (const n of names) { const x = (l ?? []).find(a => a.action_type === n); if (x) return num(x.value); } return null; };

export function makeMeta({ db, secrets, saveSecret, emit, practice, fetch: f = fetch }) {
  const token = () => practice ? '' : secrets().meta;
  async function get(path, q = {}, t = token()) {
    if (!t) fail(409, 'Connect Meta in Connections first.'); let r; try { r = await f(`https://graph.facebook.com/${V}/${path}?${new URLSearchParams(q)}`, { headers: { authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(40e3) }); } catch { fail(502, 'Meta did not answer. Try again in a minute.'); }
    const v = await r.json().catch(() => ({})); if (r.ok) return v; const c = v.error?.code; fail(502, c === 190 ? 'The Meta key has ended. Make a new one and paste it in Connections.' : [10, 200, 803].includes(c) || (c >= 200 && c < 300) ? 'This Meta key is missing a permission. Make it again with the ones listed in Connections.' : [4, 17, 32, 613].includes(c) || (c >= 80000 && c < 80010) ? "Meta's limit is reached for now. Try again in an hour." : `Meta returned an error: ${clean(v.error?.error_user_msg || v.error?.message, 160) || r.status}`);
  }
  async function pages(path, q) { const o = []; let after; for (let i = 0; i < 40; i++) { const v = await get(path, { ...q, ...(after ? { after } : {}) }); o.push(...(v.data ?? [])); after = v.paging?.next && v.paging.cursors?.after; if (!after) break; } return o; }
  async function ads() {
    const m = db.setting('meta', {}), cur = db.setting('currency', 'USD'), problems = [], sum = new Map(); let days = 0;
    for (const a of m.ads ?? []) {
      if (a.currency !== cur) { problems.push(`${a.name} pays in ${a.currency}, but the app counts in ${cur}. Change the currency in Settings to bring it in.`); continue; }
      try { for (const r of await pages(`${a.id}/insights`, { level: 'campaign', time_increment: 1, date_preset: 'last_30d', fields: 'campaign_name,spend,impressions,inline_link_clicks,actions,action_values', limit: 200 })) { const k = `${r.campaign_name}\n${r.date_start}`, o = sum.get(k) ?? { name: clean(r.campaign_name, 160), date: r.date_start, spend: 0 }; o.spend += num(r.spend) ?? 0; for (const [n, v] of [['shown', num(r.impressions)], ['clicks', num(r.inline_link_clicks)], ['leads', act(r.actions, 'lead')], ['revenue', act(r.action_values, 'omni_purchase', 'purchase')]]) if (v != null) o[n] = (o[n] ?? 0) + v; sum.set(k, o); } } catch (e) { problems.push(`${a.name}: ${e.message}`); }
    }
    db.raw.exec('BEGIN'); try { for (const r of sum.values()) { db.run("DELETE FROM ads WHERE name=? AND date=? AND platform='Ads file'", r.name, r.date); db.run('INSERT OR REPLACE INTO ads VALUES (?,?,?,?,?,?,?,?)', r.name, 'Meta', r.date, Math.round(r.spend * 100) / 100, r.shown ?? null, r.clicks ?? null, r.leads ?? null, r.revenue ?? null); days++; } db.raw.exec('COMMIT'); } catch (e) { db.raw.exec('ROLLBACK'); throw e; }
    db.save('metaPull', { at: now(), problems, days }); emit('deals'); return { days, problems };
  }
  /** One Instagram creator with their latest posts. Works for business and creator accounts only. */
  async function creator(name) {
    const ig = db.setting('meta', {}).ig; if (!token()) fail(409, 'Connect Meta in Connections first. Instagram shares these numbers only through it.'); if (!ig) fail(409, 'Your Meta key shows no Instagram business account of your own. Instagram needs one before it shows other creators.');
    let v; try { v = (await get(ig.id, { fields: `business_discovery.username(${name}){id,username,name,followers_count,media.limit(50){id,caption,permalink,timestamp,like_count,comments_count,view_count}}` })).business_discovery; } catch (e) { if (/cannot find user|Invalid user|does not exist/i.test(e.message)) fail(404, `Instagram has no business or creator account called ${name}.`); throw e; } if (!v) fail(404, `Instagram has no business or creator account called ${name}.`);
    return { id: 'ig-' + v.id, handle: v.username, name: clean(v.name || v.username, 100), followers: num(v.followers_count), videos: (v.media?.data ?? []).filter(x => num(x.view_count) != null).map(x => ({ id: 'ig-' + x.id, title: clean((x.caption ?? '').split('\n')[0], 200) || 'Reel without words', url: /^https:\/\/www\.instagram\.com\//.test(x.permalink ?? '') ? x.permalink : '', published: new Date(x.timestamp).toISOString(), views: num(x.view_count), likes: num(x.like_count), comments: num(x.comments_count) })) };
  }
  return {
    on: () => !!token(), creator, view: () => ({ meta: token() ? { ...db.setting('meta', {}), ...db.setting('metaPull', {}) } : null }),
    async connect(t) {
      if (!t) { saveSecret('meta', null); return db.save('meta', {}); } if (!/^[\w|.-]{40,500}$/.test(t)) fail(400, 'That does not look like a Meta key. It starts with EAA.');
      const why = [], try_ = async (p, q) => { try { return (await get(p, q, t)).data ?? []; } catch (e) { why.push(e.message); return []; } }, [a, p] = await Promise.all([try_('me/adaccounts', { fields: 'id,name,currency', limit: 25 }), try_('me/accounts', { fields: 'instagram_business_account{id,username}', limit: 50 })]);
      const ig = p.map(x => x.instagram_business_account).find(Boolean) ?? null; if (!a.length && !ig) fail(400, why[0] ?? 'This key shows no ad account and no Instagram business account.'); saveSecret('meta', t); db.save('meta', { ads: a.map(x => ({ id: x.id, name: clean(x.name || x.id, 80), currency: x.currency })), ig: ig && { id: ig.id, name: ig.username } }); if (a.length) await ads().catch(() => {});
    },
    api: { 'POST /api/meta/pull': ads },
    async tick(d, t) { if (token() && t >= '08:00' && db.setting('metaDay') !== today(d)) { db.save('metaDay', today(d)); if (db.setting('meta', {}).ads?.length) await ads().catch(() => {}); } },
  };
}
