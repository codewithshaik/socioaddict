/* The skills that come with the app: how good work is done, one file for each craft, in the same SKILL.md form that Claude uses. Written for this app. The owner can read each one, switch it off or make an own version. */
import { readdirSync, readFileSync } from 'node:fs';
import { BY, CODE_ONLY } from './agents.js';
import { readSkill } from './plus.js';
import { now } from './db.js';
const DIR = new URL('./skills/', import.meta.url), fail = (status, m) => { throw Object.assign(new Error(m), { status }); };
export const SKILLS = readdirSync(DIR).filter(f => /^[a-z-]+\.md$/.test(f)).sort().map(f => { const raw = readFileSync(new URL(f, DIR), 'utf8'), s = readSkill(raw); return { id: f.slice(0, -3), ...s, agents: (/^agents:(.*)$/m.exec(raw)?.[1] ?? '').split(',').map(a => a.trim()).filter(Boolean) }; });
const off = db => new Set(db.setting('kitOff', []));
/** The built-in skills one agent works with now. */
export const kitFor = (db, agent) => { const o = off(db); return SKILLS.filter(s => s.agents.includes(agent) && !o.has(s.id)); };
export const kitText = l => l.length ? `HOW GOOD WORK IS DONE HERE\nThese guides help you do the job. The form of answer that a task asks for always comes first, and so do your rules and what the owner says.\n\n${l.map(s => `## ${s.name}\n${s.text}`).join('\n\n')}` : '';

export function makeKit({ db, emit }) {
  const one = id => SKILLS.find(s => s.id === id) ?? fail(404, 'That skill is gone.'), flip = (id, on) => { const o = off(db); on ? o.delete(id) : o.add(id); db.save('kitOff', [...o]); emit('settings'); };
  return {
    view: () => { const o = off(db); return { kit: SKILLS.map(s => ({ id: s.id, name: s.name, about: s.about, agents: s.agents, on: !o.has(s.id) })) }; },
    api: {
      'GET /api/kit/:id': id => ({ id, name: one(id).name, text: one(id).text }),
      'POST /api/kit/:id': (id, b) => { one(id); if (typeof b.on !== 'boolean') fail(400, 'Say on or off.'); flip(id, b.on); },
      /* An own version takes the place of the built-in one, so an agent never gets both. */
      'POST /api/kit/:id/copy': id => { const s = one(id), n = db.insert('skills', { name: s.name, about: s.about, text: s.text, agents: JSON.stringify(s.agents.filter(a => BY[a] && !CODE_ONLY.has(a))), active: 1, created: now() }); flip(id, false); return { id: n }; },
    },
  };
}
