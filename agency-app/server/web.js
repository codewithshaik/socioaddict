/* Opens public web pages for the agents. It never reaches this computer, the home network or a page that needs a sign-in, and it sends no cookies and nothing about the owner. */
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

export const UA = 'Mozilla/5.0 (compatible; personal-agency-app/1.0)';
const PAGE = 2e6, no = m => { throw new Error(m); };

/* Every range that is not the public internet. */
const shut = new BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) shut.addSubnet(a, n, 'ipv4');
const open6 = new BlockList(); open6.addSubnet('2000::', 3, 'ipv6');
for (const [a, n] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) shut.addSubnet(a, n, 'ipv6');
/** True only for an address on the public internet. */
export function isPublic(ip) { const v = isIP(ip); return v === 4 ? !shut.check(ip, 'ipv4') : v === 6 ? open6.check(ip, 'ipv6') && !shut.check(ip, 'ipv6') : false; }

/** Reads and checks one address. Only normal web pages on their normal ports. */
export function pageUrl(u) {
  let x; try { x = new URL(String(u)); } catch { no('That is not a web address.'); }
  if (!['http:', 'https:'].includes(x.protocol) || x.username || x.password || x.port) no('Only normal public web pages can be opened.');
  const h = x.hostname.replace(/^\[|\]$/g, ''); if (isIP(h) ? !isPublic(h) : !h.includes('.') || /\.(local|localhost|internal|lan|home|corp|test|onion|arpa)\.?$/i.test(h)) no('Only public web pages can be opened.');
  x.hash = ''; return x;
}
/* The address is checked at the moment of connecting, so a name that changes its answer in between does not get through. */
const safeLookup = (host, opt, cb) => dnsLookup(host, { ...opt, all: true }, (e, l) => { if (e) return cb(e); const bad = !l.length || l.some(a => !isPublic(a.address)); if (bad) return cb(new Error('Only public web pages can be opened.')); opt.all ? cb(null, l) : cb(null, l[0].address, l[0].family); });

function once(u, { lookup = safeLookup, ms = 20e3, max = PAGE, signal } = {}) {
  return new Promise((ok, bad) => {
    const r = (u.protocol === 'https:' ? https : http).get(u, { lookup, agent: false, signal, headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1', 'accept-language': 'en;q=0.9,*;q=0.5', 'accept-encoding': 'gzip, br, deflate' } }, res => {
      const l = []; let n = 0, cut = false; const end = () => { clearTimeout(t); ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(l), cut }); };
      if (res.statusCode >= 300 && res.statusCode < 400) { res.resume(); clearTimeout(t); return ok({ status: res.statusCode, headers: res.headers, body: Buffer.alloc(0) }); }
      res.on('data', c => { n += c.length; l.push(c); if (n > max && !cut) { cut = true; end(); res.destroy(); } }); res.on('end', () => cut || end()); res.on('error', e => cut || bad(e));
    });
    const t = setTimeout(() => r.destroy(new Error('The page took too long.')), ms); r.on('error', e => { clearTimeout(t); bad(e); });
  });
}
const MAX_OUT = { maxOutputLength: 12e6 };
const unzip = (b, enc) => { try { return enc === 'gzip' ? gunzipSync(b, MAX_OUT) : enc === 'br' ? brotliDecompressSync(b, MAX_OUT) : enc === 'deflate' ? inflateSync(b, MAX_OUT) : b; } catch { return no('The page could not be read.'); } };

/** Gets one page and follows up to four redirects, each checked like the first address. */
export async function getPage(address, opt = {}) {
  let u = (opt.check ?? pageUrl)(address);
  for (let hop = 0; ; hop++) {
    let r; try { r = await once(u, opt); } catch (e) { no(/public web pages|too long/.test(e.message) ? e.message : 'The page did not open.'); }
    if (r.status >= 300 && r.status < 400 && r.headers.location) { if (hop > 3) no('The page sends visitors in circles.'); u = (opt.check ?? pageUrl)(new URL(r.headers.location, u)); continue; }
    if (r.status === 401 || r.status === 403 || r.status === 429) no('This site does not let programs read that page.');
    if (r.status === 404 || r.status === 410) no('That page does not exist.'); if (r.status >= 400) no(`The site answered with an error (${r.status}).`);
    const type = String(r.headers['content-type'] ?? 'text/html').toLowerCase(); if (!/text\/|xhtml|xml/.test(type)) no('That address is a file, not a page with words.');
    if (r.cut && r.headers['content-encoding']) no('That page is too big to read.');
    const raw = unzip(r.body, r.headers['content-encoding']), set = /charset=["']?([\w-]+)/.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(raw.subarray(0, 2048).toString('latin1'))?.[1] ?? 'utf-8';
    let text; try { text = new TextDecoder(set).decode(raw); } catch { text = raw.toString('utf8'); } return { url: u.href, type, html: text, size: raw.length, headers: r.headers };
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', hellip: '...', mdash: '-', ndash: '-', copy: '(c)', reg: '(R)', trade: '(TM)', euro: '€', pound: '£', bull: '-', middot: '-' };
export const plain = s => String(s ?? '').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => { if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? m; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return n > 31 ? String.fromCodePoint(n) : ' '; } catch { return ''; } });
const flat = s => plain(s).replace(/\s+/g, ' ').trim();
const attr = (tag, n) => { const m = new RegExp(`[\\s"']${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m && (m[1] ?? m[2] ?? m[3]); };
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']), SKIP = new Set(['noscript', 'svg', 'template', 'iframe', 'nav', 'footer', 'button', 'select']), LINE = new Set(['p', 'div', 'br', 'tr', 'section', 'blockquote', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'article', 'main', 'header', 'aside', 'dt', 'dd']);

/** Turns a page into its title, date, words and links in one walk from start to end, so no page can make it slow. Words that the page hides from people are left out. */
export function readHtml(html, base, all = false) {
  const low = html.toLowerCase(), out = [], links = [], had = new Set(), meta = {}, dates = []; let i = 0, title = '', skip = null, deep = 0, a = null, from = -1, to = -1, tags = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i), text = html.slice(i, lt < 0 ? undefined : lt); if (text && !skip) { out.push(text); if (a) a.text += text; } if (lt < 0) break;
    if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); if (e < 0) break; i = e + 3; continue; }
    const gt = html.indexOf('>', lt); if (gt < 0) break; const tag = html.slice(lt, Math.min(gt + 1, lt + 4000)), m = /^<(\/?)([a-z][\w-]*)/i.exec(tag); i = gt + 1; if (!m) { if (!skip && !/^<[!?/]/.test(tag)) { out.push('<'); i = lt + 1; } continue; }
    const shut = !!m[1], n = m[2].toLowerCase(); tags++;
    if (!shut && (n === 'script' || n === 'style' || n === 'title' || n === 'textarea')) { const e = low.indexOf('</' + n, i); if (e < 0) break; const body = html.slice(i, e); if (n === 'title' && !title) title = flat(body); if (n === 'script' && /ld\+json/i.test(tag)) dates.push(/"datePublished"\s*:\s*"([^"]{8,40})"/.exec(body)?.[1]); i = e; continue; }
    if (n === 'meta') { const k = (attr(tag, 'property') ?? attr(tag, 'name') ?? attr(tag, 'itemprop'))?.toLowerCase(); if (k && !(k in meta)) meta[k] = flat(attr(tag, 'content') ?? ''); continue; }
    if (skip) { if (n === skip) { deep += shut ? -1 : 1; if (!deep) skip = null; } continue; }
    if (!shut && !VOID.has(n) && !tag.endsWith('/>') && n !== 'body' && n !== 'html' && ((!all && SKIP.has(n)) || /\shidden(?=[\s>=])|aria-hidden=["']?true|display:\s*none|visibility:\s*hidden|font-size:\s*0(?![.\d])|opacity:\s*0(?![.\d])/i.test(tag))) { skip = n; deep = 1; out.push(' '); continue; }
    if (n === 'time' && !shut) dates.push(attr(tag, 'datetime'));
    if ((n === 'main' || n === 'article')) { if (!shut && from < 0) from = out.length; if (shut) to = out.length; }
    if (n === 'a') { if (a) { const t = flat(a.text).slice(0, 90); let u = null; try { u = new URL(plain(a.href), base); u.hash = ''; } catch { /* not an address */ } if (u && t && /^https?:$/.test(u.protocol) && u.href.length <= 500 && !had.has(u.href) && links.length < 400) { had.add(u.href); links.push({ url: u.href, text: t }); } a = null; } if (!shut) { const href = attr(tag, 'href'); if (href) a = { href, text: '' }; } }
    out.push(shut ? LINE.has(n) ? '\n' : ' ' : /^h[1-4]$/.test(n) ? `\n\n${'#'.repeat(+n[1])} ` : n === 'li' ? '\n- ' : LINE.has(n) ? '\n' : ' '); if (a && out.at(-1) !== ' ') a.text += ' ';
  }
  const tidy = l => plain(l.join('')).replace(/[ \t\r\u00a0]+/g, ' ').split('\n').map(x => x.trim()).filter((x, k, l) => x || l[k - 1]).join('\n').trim();
  const whole = tidy(out), main = from >= 0 && to > from ? tidy(out.slice(from, to)) : ''; const text = main.length > 400 ? main : whole; if (!all && text.length < 200 && tags > 20) { const v = readHtml(html, base, true); if (v.text.length > text.length * 2) return { ...v, loose: true }; }
  const date = [meta['article:published_time'], meta.datepublished, ...dates, meta.date].map(d => /^\d{4}-\d\d-\d\d/.exec(d ?? '')?.[0]).find(Boolean) ?? '';
  return { title: (title || meta['og:title'] || '').slice(0, 300), about: (meta['og:description'] || meta.description || '').slice(0, 400), date, text, links, meta };
}
