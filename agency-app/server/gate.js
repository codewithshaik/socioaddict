/* The gate between a draft and the public. Pure, so it can be tested alone. */
import { createHash } from 'node:crypto';
const sorted = v => v === null || typeof v !== 'object' ? v ?? null : Array.isArray(v) ? v.map(sorted) : Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])]));
/** A fingerprint of everything the public would see. */
export const digest = p => createHash('sha256').update(JSON.stringify(sorted({ captions: p.captions ?? {}, image: p.image ?? null, video: p.video ?? null, media: p.media?.map(m => m.file ? { file: m.file, use: !!m.use } : m) ?? null, claims: p.claims ?? null, ...(p.extra ? { extra: p.extra } : {}) }))).digest('hex');
export const clean = (s, n = 4000) => String(s ?? '').slice(0, n);
export const isUrl = u => /^https:\/\/[^\s"'<>]+$/.test(u ?? '');

/** Why a post may not go out. An empty list means it may. */
export function blockers(p, { approval = true } = {}) {
  const no = [], d = digest(p), caps = Object.entries(p.captions ?? {});
  if (p.practice) no.push('This is a practice post. It can never be published.');
  if (!caps.length) no.push('It has no caption.');
  for (const [k, c] of caps) if (!String(c).trim()) no.push(`The ${k} caption is empty.`);
  if (!p.media?.length) no.push('It has no finished image or video file yet.');
  if ((p.media?.some(m => m.own) || Object.keys(p.clips ?? {}).length) && !p.rights) no.push('Confirm that you may use the file you added.');
  if (!Array.isArray(p.claims)) no.push('It has not been fact checked.');
  for (const c of p.claims ?? []) if (!c.ok || !c.source) no.push('Unproven claim: ' + c.text);
  if (!p.review) no.push('It has not been reviewed.');
  else if (p.review.digest !== contentDigest(p)) no.push('The words changed after the review. Check it again.');
  else if (!p.review.pass) no.push('The compliance reviewer did not pass it.');
  if (approval) { if (!p.approval) no.push('You have not approved it.'); else if (p.approval.digest !== d) no.push('It changed after you approved it.'); }
  return no;
}
/** The words only. The file is drawn from them after the review, so it is not part of what was reviewed. */
export const contentDigest = p => digest({ ...p, extra: undefined, media: p.media?.filter(m => m.own).map(m => m.file) ?? [] });

export const norm = u => String(u ?? '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/[/.,;:)\]]+$/, '');
/** Every web address in some text or saved answer, each once. */
export const urls = v => [...new Set(((typeof v === 'string' ? v : JSON.stringify(v ?? '')).match(/https?:\/\/[^\s"'<>\\)\]]+/g) ?? []).map(norm).filter(u => u.includes('.')))];
