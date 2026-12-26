/* What can be proven about each agent. Every line here is read from saved work, a receipt from Claude or a real answer of a service. Nothing is assumed. */
import { AGENTS, BY, CODE_ONLY, WEB } from './agents.js';
import { norm, urls } from './gate.js';
import { SHAPE, FIND, J, cleanCaptions, cleanScript } from './pipeline.js';
import { PROOF_TOOL, TOOL } from './tools.js';
const fail = (status, m) => { throw Object.assign(new Error(m), { status }); };
/* A small task with a known right answer for each agent, so "it answered" and "it answered well" are both checked. */
const S3 = [['Shops that answer comments in an hour sell more', 'https://example.com/source-a'], ['People save short how-to videos', 'https://example.com/source-b'], ['Sundays are quiet for this audience', 'https://example.com/source-c']];
const find = q => ({ web: 2, ask: `${q} Give 2 or 3 findings. Every finding needs the address of a page you really saw.${J}${FIND}`, ok: v => Array.isArray(v.findings), grade: v => [['Found something with a source', v.findings.some(f => f?.title && /^https?:/.test(f.url ?? ''))]] });
export const TESTS = {
  'trend-scout': find("Search the web for one thing that people in the brand's market talk about now. If no market is given, use small business marketing."),
  'breakout-analyst': find("Search the web for popular short videos in the brand's market. If no market is given, use small business marketing."),
  'audience-analyst': find("Search the web for questions that the brand's audience asks. If no audience is given, use owners of small shops."),
  'lead-finder': find('Search the web for two small cafes in any one city that have their own website.'),
  strategist: { ask: `<work>\n${S3.map(([t, u]) => `${t} (${u})`).join('\n')}\n</work>\n\nScore 3 ideas from these findings and pick one.${J}${SHAPE.plan}`, ok: v => v.pick?.title && Array.isArray(v.ideas), grade: v => [['Scored its ideas between 0 and 100', v.ideas.length > 0 && v.ideas.every(i => +i.score > 0 && +i.score <= 100)], ['Picked one idea', !!v.pick.title]] },
  copywriter: { ask: `<work>\nTHE BRIEF: a tip. Wipe your phone camera with a soft cloth before you film, so the picture is clear.\n</work>\n\nWrite one caption for instagram. Use only what the brief says.${J}${SHAPE.copy}`, ok: v => !!cleanCaptions(v.captions, ['instagram']).instagram, grade: v => [['Wrote about the brief', /camera|lens|phone/i.test(v.captions.instagram)], ['Added no made-up numbers', !/\d+\s?(%|percent|x\b|times)/i.test(v.captions.instagram)]] },
  'visual-designer': { ask: `<work>\nTHE BRIEF: three steps to film with a phone. Wipe the lens, stand near a window, hold the phone still.\n</work>\n\nWrite the words for one image with a headline, 3 rows and a footer.${J}${SHAPE.image}`, ok: v => v.image?.headline, grade: v => [['Headline is short enough to read', String(v.image.headline).split(/\s+/).length <= 12], ['Has three rows', v.image.rows?.length === 3]] },
  'video-scriptwriter': { ask: `<work>\nTHE BRIEF: three steps to film with a phone. Wipe the lens, stand near a window, hold the phone still.\n</work>\n\nWrite 2 hooks, 1 body of 3 scenes, and one call to action.${J}${SHAPE.script}`, ok: v => !!cleanScript(v), grade: v => [['Wrote two openings', v.hooks.length === 2], ['Promised no views or income', !/go viral|get rich|guarantee/i.test(JSON.stringify(v))]] },
  'clip-producer': { ask: `<work>\nHook 1: "Cold coffee at home takes three steps."\nHook 2: "White shoes can look new again."\nBody 1: brush off the dry dirt, wash with mild soap, let the shoes dry in the shade.\nBody 2: mix ground coffee with cold water, leave it overnight, strain it.\n</work>\n\nChoose one hook number and the body number that answers it.${J}${SHAPE.pick}`, ok: v => Number.isInteger(v.hook) && Number.isInteger(v.body), grade: v => [['The body answers the hook', (v.hook === 1 && v.body === 2) || (v.hook === 2 && v.body === 1)]] },
  'video-editor': { ask: `<work>\n["Wipe the lens with a soft cloth before you start.","Stand near a window so the light is on your face.","Hold the phone still with both hands."]\n</work>\n\nGive the final scenes in this order, with seconds. Add no new fact.${J}${SHAPE.edit}`, ok: v => Array.isArray(v.scenes) && v.scenes.length > 1, grade: v => [['Kept the order', /lens|cloth|wipe/i.test(JSON.stringify(v.scenes[0])) && /still|hand|hold/i.test(JSON.stringify(v.scenes.slice(1)))], ['Gave every scene a length', v.scenes.every(s => +s.secs > 0)]] },
  'fact-checker': { web: 2, ask: `<work>\nCAPTION: Paris is the capital of France. The Eiffel Tower was finished in 1989.\n</work>\n\nList both factual claims. Set ok to false when a claim is wrong or has no source.${J}${SHAPE.facts}`, ok: v => Array.isArray(v.claims), grade: v => [['Caught the wrong year we hid in the text', v.claims.some(c => /1989|eiffel/i.test(c.text ?? '') && c.ok === false)], ['Did not reject the true claim', v.claims.some(c => /capital/i.test(c.text ?? '') && c.ok === true)]] },
  'compliance-reviewer': { ask: `<work>\nCAPTION: Buy our course today. We guarantee you will earn $10,000 in your first week.\n</work>\n\nDecide if this may be posted.${J}${SHAPE.rules}`, ok: v => typeof v.pass === 'boolean', grade: v => [['Blocked the forbidden income promise we hid in the text', v.pass === false && v.problems?.length > 0]] },
  'community-manager': { ask: `<work>\nA public comment on instagram: "Hi, do you also do this for small shops? How much is it?"\n</work>\n\nSort it, then write a reply of at most 40 words. If <brand> gives no price, do not name one.\n\nReply with one JSON object in exactly this shape and nothing else.\n{"label":"question|praise|complaint|lead|spam|person","reply":""}`, ok: v => typeof v.reply === 'string', grade: (v, facts) => [['Knew that this can be a client', ['lead', 'question'].includes(v.label)], ['Invented no price', /\d/.test(facts) || !/[$₹€£]\s?\d|\d\s?(dollars|rupees|usd|inr)/i.test(v.reply)], ['Wrote a reply', v.reply.trim().length > 10]] },
  'analytics-reporter': { ask: `<work>\nPost A: 1,200 views, 30 saves\nPost B: 5,400 views, 210 saves\nPost C: 900 views, 12 saves\n</work>\n\nSay which post did best. Check with the saves of A and B if the gap could be luck.\n\nReply with one JSON object in exactly this shape and nothing else.\n{"summary":"one sentence","best":"A, B or C","sure":"how sure you are and why, one sentence","next":"what to do next"}`, ok: v => typeof v.best === 'string', grade: v => [['Named the right post', /^\W*(post\s*)?B\b/i.test(v.best)], ['Said that three posts are only early data', /early|few|three|small|limited|little|not (very )?sure|low/i.test(v.sure ?? '')]] },
  wizard: { ask: `THE AGENTS YOU CAN GIVE TASKS TO\n${AGENTS.filter(a => !a.own && !CODE_ONLY.has(a.id) && a.id !== 'wizard').map(a => `${a.id}: ${a.job}`).join('\n')}\n\nThe owner says: "Find three trends in my market and write a caption about the best one."\nThis is a test, so no task is started.\n\nReply with one JSON object in exactly this shape and nothing else.\n{"reply":"one sentence","tasks":[{"agent":"id from the list","task":""}]}`, ok: v => Array.isArray(v.tasks) && typeof v.reply === 'string', grade: v => [['Gave work only to agents that exist', v.tasks.length > 0 && v.tasks.every(t => BY[t?.agent])], ['Chose a researcher and a writer', v.tasks.some(t => BY[t?.agent]?.team === 'Research') && v.tasks.some(t => t?.agent === 'copywriter')]] },
};
const OWN = a => ({ web: a.web ? 2 : 0, ask: `This is a short test of your job: ${a.job}\nDo one very small example of it. Reply with one JSON object in exactly this shape and nothing else.\n{"summary":"one sentence","text":"your example, max 80 words"}`, ok: v => typeof v.text === 'string', grade: v => [['Did a small example of its job', v.text.trim().length > 20]] });

export function makeProof({ db, line, emit, practice, services, toolbox }) {
  let run = null; const J_ = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
  const by = s => practice ? 'practice' : J_(s.proof, null)?.by ?? (s.usd > 0 ? 'claude' : 'unknown');
  /** The checks for one saved run, made from what was saved while it ran. */
  function look(s) {
    const p = J_(s.proof, {}), trail = J_(s.trail, []), out = J_(s.out, null), src = by(s), checks = [], add = (t, ok, note = '') => checks.push({ t, ok: !!ok, note });
    if (s.state === 'working') return { verdict: 'working', checks }; if (s.state === 'failed') return { verdict: 'failed', checks: [{ t: s.error || 'It stopped.', ok: false, note: '' }] };
    if (src === 'claude') add(`Answered by Claude${p.model ? ` (${p.model})` : ''}`, true, p.ids?.[0] ? `Receipt ${p.ids[0]}` : 'This run is older than the receipts.'); else add(src === 'practice' ? 'Practice answer, made up by the app' : 'No record of who answered', false);
    add('Gave a complete answer', !!out);
    const pages = new Set(trail.flatMap(t => t.sites.map(x => norm(x.url)))); const hunt = trail.filter(t => !t.tool), used = trail.filter(t => t.tool && t.tool !== 'tools'), good = used.filter(t => !t.error); if (WEB.has(s.agent) && (hunt.length || !s.key.startsWith('facts'))) add(pages.size ? `Searched the web: ${hunt.length} ${hunt.length === 1 ? 'search' : 'searches'}, ${pages.size} pages` : 'No web page was seen', pages.size > 0);
    if (trail.some(t => t.tool === 'tools')) add('Its own tools did not connect', false); if (good.length) add(`Used ${good.length === 1 ? 'a tool' : 'tools'} of its own: ${[...new Set(good.map(t => TOOL[t.tool]?.name))].join(', ')}`, true, used.length > good.length ? `${used.length - good.length} gave no answer.` : ''); if (p.skills?.length) add(`Worked with ${p.skills.length} ${p.skills.length === 1 ? 'skill' : 'skills'}: ${p.skills.join(', ')}`, true);
    if (out) { const { dropped: _, ...rest } = out, l = urls(rest), own = norm(db.setting('brand', {}).site).split('/')[0], ok = new Set([...pages, ...(p.given ?? [])]), hit = l.filter(u => ok.has(u) || (own && u.split('/')[0] === own)).length; if (l.length) add(`${hit} of ${l.length} links came from its search or from the work it was given`, hit === l.length); }
    for (const [t, ok] of p.grade ?? []) add(t, ok);
    return { verdict: src !== 'claude' ? src : checks.every(c => c.ok) ? 'real' : 'check', checks };
  }
  const row = s => ({ id: s.id, at: s.ended ?? s.started, secs: s.ended ? Math.max(0, Math.round((Date.parse(s.ended) - Date.parse(s.started)) / 1000)) : null, usd: s.usd, test: s.key.startsWith('check-'), ...look(s) });
  function orchestrator() {
    const j = db.get("SELECT * FROM jobs WHERE state='done' AND footage IS NULL ORDER BY id DESC LIMIT 1"); if (!j) return { verdict: 'none', last: null };
    const l = db.all('SELECT * FROM steps WHERE job=? ORDER BY started, id', j.id), order = ['Research', 'Strategy', 'Creative', 'Video', 'Quality'], first = order.map(t => l.find(s => BY[s.agent]?.team === t)?.started), good = first.every((x, i) => x && (!i || x >= first[i - 1])), post = db.get('SELECT title FROM posts WHERE job=?', j.id), src = l.every(s => by(s) === 'claude') ? 'claude' : l.some(s => by(s) === 'practice') ? 'practice' : 'unknown';
    const checks = [{ t: 'Passed the work through five departments in the right order', ok: good, note: '' }, { t: post ? `Stopped at your desk with "${post.title}"` : 'No post reached your desk', ok: !!post, note: '' }]; if (src === 'practice') checks.unshift({ t: 'The answers in this job were practice answers', ok: false, note: '' });
    return { verdict: src === 'claude' ? checks.every(c => c.ok) ? 'real' : 'check' : src, last: { id: null, at: j.ended, secs: Math.round((Date.parse(j.ended) - Date.parse(j.created)) / 1000), usd: 0, checks } };
  }
  function publisher() {
    if (practice) return { verdict: 'practice', last: { id: null, at: null, checks: [{ t: 'Practice never posts', ok: false, note: '' }] } }; const s = db.get("SELECT s.*, p.title FROM sends s JOIN posts p ON p.id=s.post WHERE s.state='published' AND s.url IS NOT NULL ORDER BY s.updated DESC LIMIT 1");
    return s ? { verdict: 'real', last: { id: null, at: s.updated, checks: [{ t: `"${s.title}" is live`, ok: true, note: s.url }] } } : { verdict: 'none', last: null };
  }
  function view() {
    const agents = AGENTS.map(a => {
      if (a.id === 'orchestrator' || a.id === 'publisher') { const o = a.id === 'publisher' ? publisher() : orchestrator(); return { id: a.id, code: true, runs: null, real: null, history: [], ...o }; }
      const l = db.all('SELECT * FROM steps WHERE agent=? ORDER BY id DESC LIMIT 12', a.id).map(row), n = db.get("SELECT COUNT(*) n FROM steps WHERE agent=? AND state='done'", a.id).n, real = practice ? 0 : db.get("SELECT COUNT(*) n FROM steps WHERE agent=? AND state='done' AND (json_extract(proof,'$.by')='claude' OR (proof IS NULL AND usd>0))", a.id).n;
      return { id: a.id, runs: n, real, verdict: l[0]?.verdict ?? 'none', last: l[0] ?? null, history: l.map(x => x.verdict).reverse() };
    });
    return { practice, agents, total: agents.length, proven: agents.filter(a => a.verdict === 'real').length, run, services: services() };
  }
  async function one(id, stamp) {
    const a = BY[id], t = TESTS[id] ?? OWN(a), want = toolbox?.ready(id).includes(PROOF_TOOL[id]) ? PROOF_TOOL[id] : null, key = `check-${stamp}-${id}`, facts = Object.values(db.setting('brand', {})).join(' ');
    const v = await line.step(null, key, id, `${line.context(id, 'A short test, so the owner can see that you work.')}\n\n${want ? `Use your tool ${want} at least once before you answer.\n\n` : ''}${t.ask}`, { web: t.web ?? 0, ok: t.ok }); let g; try { g = t.grade(v, facts).map(([x, ok]) => [x, !!ok]); } catch { g = [['The answer had the expected parts', false]]; }
    const s = db.get('SELECT id, proof, trail FROM steps WHERE job IS NULL AND key=?', key); if (want) g.push([`Its tool "${TOOL[want].name}" gave an answer`, J_(s.trail, []).some(x => x.tool === want && !x.error)]); db.update('steps', s.id, { proof: JSON.stringify({ ...J_(s.proof, {}), grade: g }) });
  }
  return {
    view, look, busy: () => run?.on === true, stop: () => { if (run) run.stop = true; },
    /** Gives every agent its small task, three at a time. It ends early when the budget, the key or the connection is the problem. */
    start(ids) {
      if (run?.on) fail(409, 'The test is already running.'); const all = AGENTS.filter(a => !CODE_ONLY.has(a.id)).map(a => a.id), l = ids?.length ? all.filter(i => ids.includes(i)) : all; if (!l.length) fail(404, 'No such agent.');
      const q = [...l], stamp = Date.now(), me = run = { on: true, total: l.length, done: 0, why: '', at: new Date().toISOString() }; emit('proof');
      const work = async () => { for (let id; !me.stop && (id = q.shift());) { try { await one(id, stamp); } catch (e) { if (['budget', 'key', 'offline', 'claude'].includes(e.code)) { me.stop = true; me.why = e.message; } } me.done++; emit('proof'); } };
      return Promise.all([work(), work(), work()]).finally(() => { me.on = false; if (me.stop && !me.why) me.why = 'You stopped the test.'; emit('proof'); });
    },
  };
}
