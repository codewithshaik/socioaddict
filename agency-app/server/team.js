/* People who work with the owner. Each has a name, a password and a role, and the server checks the role on every request. */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { clean } from './gate.js';
import { now } from './db.js';
const fail = (status, m) => { throw Object.assign(new Error(m), { status }); }, slow = promisify(scrypt);
/* An editor makes content. Everything that is not in this list is closed, also what is added later. */
const EDITOR = [/^GET \/api\/(state|events|results|breakouts|research|brain|footage|talks|tests|films|posts|jobs|agents|steps|skills)(\/|$)/, /^GET \/api\/activity\/(posts|agents|files)$/, /^POST \/api\/posts\/\d+\/(notes|edit|check|rights|use|unclip|reject|file)$/, /^POST \/api\/(ideas|todos)(\/\d+)?$/, /^POST \/api\/todos\/\d+\/run$/, /^POST \/api\/footage(\/file|\/\d+(\/(use|post|look))?)$/, /^POST \/api\/talks\/\d+\/(draft|done)$/, /^POST \/api\/jobs(\/\d+\/(stop|again))?$/, /^POST \/api\/(tests|films)(\/\d+)?$/];
/* A manager runs the agency, but keys, sign-ins and the computer stay with the owner. */
const OWNER = [/^POST \/api\/(keys|phone|members|mail|slack|clipper|backup|awake|quit|limits|maker|toolset|toolcheck)(\/|$)/, /^GET \/api\/computer$/];
export const allowed = (role, method, path) => { const k = `${method === 'HEAD' ? 'GET' : method} ${path}`; return role === 'owner' || (role === 'manager' ? !OWNER.some(r => r.test(k)) : role === 'editor' ? EDITOR.some(r => r.test(k)) : false); };
/* A Claude plan is for one person, so nobody else may start work that runs on it. */
const AGENTS_RUN = /^POST \/api\/(jobs|jobs\/\d+\/again|todos\/\d+\/run|talks\/\d+\/draft|footage\/\d+\/(post|look)|posts\/\d+\/check|agents\/[\w-]+\/task|workflows\/\d+\/(run|yes)|autodraft|wizard|ask|proof|report|brain\/file)$/;
export const startsAgent = (method, path) => AGENTS_RUN.test(`${method} ${path}`);
/** What an editor's screen gets: the content, without clients, money or spending. */
export const forEditor = s => ({ ...s, deals: [], money: [], moves: [], ads: [], magnets: [], projects: [], work: s.work.map(w => ({ ...w, usd: 0 })), steps: s.steps.map(x => ({ ...x, usd: 0 })), plan: null, settings: { ...s.settings, used: 0, cap: 0 }, mail: s.mail && {}, meta: s.meta && {}, notes: {}, answers: {} });

export function makeTeam({ db, emit }) {
  const row = id => db.get('SELECT * FROM members WHERE id=?', id), hash = async (p, salt) => (await slow(String(p), salt, 32)).toString('hex');
  return {
    row, on: () => !!db.get('SELECT 1 x FROM members'), list: () => db.all('SELECT id,name,role,created,seen FROM members ORDER BY name'),
    async check(name, p) { const m = db.get('SELECT * FROM members WHERE name=? COLLATE NOCASE', String(name).trim()), h = Buffer.from(await hash(p, m?.salt ?? 'none'), 'hex'); if (!m || !timingSafeEqual(h, Buffer.from(m.hash, 'hex'))) return null; db.update('members', m.id, { seen: now() }); return m; },
    api: {
      'GET /api/members': () => db.all('SELECT id,name,role,created,seen FROM members ORDER BY name'),
      'POST /api/members': async (_, b) => {
        const name = clean(b.name, 40).trim(), role = b.role === 'manager' ? 'manager' : 'editor', old = +b.id ? row(+b.id) ?? fail(404, 'That person is gone.') : null; if (!name) fail(400, 'Write a name.'); if (db.get('SELECT 1 x FROM members WHERE name=? COLLATE NOCASE AND id!=?', name, old?.id ?? 0)) fail(409, 'Someone already has this name.'); const p = String(b.password ?? ''); if ((!old || p) && p.length < 10) fail(400, 'Use a password of 10 characters or more.');
        const u = { name, role }; if (p) { u.salt = randomBytes(16).toString('hex'); u.hash = await hash(p, u.salt); } if (old) db.update('members', old.id, u); else db.insert('members', { ...u, created: now() }); emit('settings');
      },
      'POST /api/members/:id/delete': id => { db.run('DELETE FROM members WHERE id=?', id); emit('settings'); },
    },
  };
}
