/* The daily check: real numbers from Zernio in, lessons for the agents out. A missing number stays missing. */
import { now, today } from './db.js';
const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
const sum = l => { const v = l.map(num).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const back = n => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - n); return today(d); };

export async function dailyCheck(db, z) {
  const acc = await z.accounts(), problems = [], at = now();
  db.run("UPDATE accounts SET state='gone'");
  for (const a of acc) db.run('INSERT INTO accounts (id,platform,name,state) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET platform=excluded.platform,name=excluded.name,state=excluded.state', a.id, a.platform, a.name, a.state);
  const live = acc.filter(a => a.state === 'connected' && a.platform !== 'x'), ids = live.map(a => a.id); if (!ids.length) return { accounts: 0, problems };
  const attempt = async (what, fn) => { try { await fn(); } catch (e) { problems.push(`${what}: ${e.message}`); } };
  for (let i = 0; i < ids.length; i += 25) {
    const part = ids.slice(i, i + 25);
    await attempt('Daily numbers', async () => { for (const r of await z.days(part, back(30), today())) { const m = r.metrics ?? {}; if (!r.accountId || !r.date) continue; const v = [num(m.followers), num(m.views), num(m.reach), sum([m.likes, m.comments, m.shares, m.saves])]; if (v.every(x => x == null)) continue;
      db.run('INSERT INTO days (account,date,followers,views,reach,engagement,source,at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(account,date) DO UPDATE SET followers=COALESCE(excluded.followers,followers),views=COALESCE(excluded.views,views),reach=COALESCE(excluded.reach,reach),engagement=COALESCE(excluded.engagement,engagement),source=excluded.source,at=excluded.at', r.accountId, r.date.slice(0, 10), ...v, 'Zernio', at); } });
    await attempt('Posts', async () => { for (const r of await z.posts(part, back(90), today())) { const m = r.metrics ?? {}, id = `${r.accountId}:${r.platformPostId ?? r.postId ?? r.externalPostId}`;
      db.run('INSERT OR REPLACE INTO results (id,account,title,url,published,views,reach,likes,comments,shares,saves,source,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', id, r.accountId, String(r.post?.content ?? '').split('\n')[0].slice(0, 160) || 'No title', /^https:\/\//.test(r.platformPostUrl ?? '') ? r.platformPostUrl : null, r.publishedAt ?? null, num(m.views), num(m.reach), num(m.likes), num(m.comments), num(m.shares), num(m.saves), 'Zernio', at); } });
  }
  for (const a of live.filter(a => ['instagram', 'youtube', 'facebook', 'tiktok'].includes(a.platform))) await attempt(`Audience of ${a.name}`, async () => {
    const rows = await z.audience(a.id); if (!rows.length) return; db.run('DELETE FROM audience WHERE account=?', a.id);
    for (const r of rows) { const [unit, value] = Object.entries(r.metrics ?? {}).find(([, v]) => typeof v === 'number') ?? []; if (value != null && r.breakdown && r.dimension) db.run('INSERT OR REPLACE INTO audience (account,kind,label,value,unit,at) VALUES (?,?,?,?,?,?)', a.id, String(r.breakdown), String(r.dimension), value, unit, at); } });
  db.save('lastCheck', { at, accounts: ids.length, problems });
  return { accounts: ids.length, problems };
}

/** Each post against the middle post of its own account, once that account has three. */
export function ranked(rows) {
  const by = Map.groupBy(rows.filter(r => r.views != null), r => r.account), out = [];
  for (const l of by.values()) { const v = l.map(r => r.views).sort((a, b) => a - b), n = v.length, mid = n % 2 ? v[n >> 1] : (v[n / 2 - 1] + v[n / 2]) / 2; for (const r of l) out.push({ ...r, times: n >= 3 && mid > 0 ? r.views / mid : null, of: n }); }
  return out.sort((a, b) => (b.times ?? -1) - (a.times ?? -1) || b.views - a.views);
}
/** What every agent is told about past results. Empty until there are real numbers. */
export function lessonsText(db) {
  const name = Object.fromEntries(db.all('SELECT * FROM accounts').map(a => [a.id, `${a.name} on ${a.platform}`])), r = ranked(db.all('SELECT * FROM results')).filter(p => p.times != null), o = [];
  const own = db.setting('lessons', []); if (own.length) o.push('Lessons kept so far:\n' + own.slice(-15).map(l => '- ' + l.text).join('\n'));
  const line = p => `- "${p.title}" on ${name[p.account] ?? 'an account'}: ${p.views} views, ${p.times.toFixed(1)} times the middle post of ${p.of}`;
  const hi = r.filter(p => p.times >= 1.3).slice(0, 5), lo = r.filter(p => p.times <= 0.7).slice(-5);
  if (hi.length) o.push('Did better than usual:\n' + hi.map(line).join('\n')); if (lo.length) o.push('Did worse than usual:\n' + lo.map(line).join('\n'));
  for (const [id, l] of Map.groupBy(db.all('SELECT * FROM audience ORDER BY value DESC'), a => a.account)) o.push(`Audience of ${name[id] ?? 'an account'}, largest groups first: ` + [...Map.groupBy(l, a => a.kind)].map(([k, v]) => `${k}: ${v.slice(0, 3).map(x => x.label).join(', ')}`).join('; '));
  return o.join('\n');
}
