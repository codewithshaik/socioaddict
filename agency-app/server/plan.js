/* Runs one agent once through the owner's own Claude Code, signed in with the owner's own Claude plan. The app never sees the sign-in, uses no API key, and stops before paid extra use where Claude Code reports it. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { now, today } from './db.js';

export const MODELS = {
  'claude-sonnet-5-6': { name: 'Sonnet 5.6', note: 'Uses less of your plan' },
  'claude-opus-5-6': { name: 'Opus 5.6', note: 'Best work, uses more of your plan' },
};
export const MODEL = 'claude-sonnet-5-6', RUNS = 60, NEED = '2.1.357';
export class Stop extends Error { constructor(code, message) { super(message); this.code = code; } }

/** Finds the JSON object in a reply. */
export function readJson(text) {
  const t = String(text), tries = [t, ...[...t.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map(m => m[1]), t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)];
  for (const x of tries) try { const v = JSON.parse(x); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* next */ }
  return null;
}
const older = (a, b) => { const [x, y] = [a, b].map(v => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
const clock = ms => new Date(ms).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });

/** A Mac app starts with a short PATH, so the usual places are looked at too. */
export function findClaude(env = process.env, home = homedir()) {
  if (env.AGENCY_CLAUDE) return env.AGENCY_CLAUDE;
  return [join(home, '.local/bin'), join(home, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin', ...(env.PATH ?? '').split(delimiter).filter(Boolean)].map(d => join(d, 'claude')).find(p => existsSync(p)) ?? null;
}
/** Everything that could switch Claude Code from the plan to a paid key or another provider is left out. */
export const cleanEnv = (env, bin) => ({ ...Object.fromEntries(Object.entries(env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE|AWS_|VERTEX|GOOGLE_|CLOUD_ML|NODE_OPTIONS$)/.test(k) || k === 'CLAUDE_CONFIG_DIR')), PATH: [dirname(bin), dirname(process.execPath), env.PATH, '/usr/bin', '/bin'].filter(Boolean).join(delimiter) });

/** Adds a search, or the pages it really returned, to the trail. */
export function readEvent(m, trail) {
  if (m.parent_tool_use_id) return false; let hit = false; const list = Array.isArray(m.message?.content) ? m.message.content : [];
  if (m.type === 'assistant') for (const b of list) if (b.type === 'tool_use' && b.name === 'WebSearch' && b.input?.query && !trail.some(t => t.id === b.id)) { trail.push({ id: b.id, q: String(b.input.query).slice(0, 200), at: now(), sites: [] }); hit = true; }
  if (m.type === 'user') for (const b of list) if (b.type === 'tool_result') {
    const s = trail.find(t => t.id === b.tool_use_id); if (!s) continue; hit = true;
    const r = (Array.isArray(m.tool_use_result?.results) ? m.tool_use_result.results : []).flatMap(x => Array.isArray(x?.content) ? x.content : []), seen = new Set();
    s.sites = r.filter(x => /^https?:\/\//.test(x?.url ?? '') && !seen.has(x.url) && seen.add(x.url)).slice(0, 12).map(x => ({ url: x.url.slice(0, 600), title: String(x.title ?? '').slice(0, 200), age: null }));
    if (b.is_error || !s.sites.length) s.error = 'unavailable';
  }
  return hit;
}

export function makePlan({ db, dir, env = process.env, onChange = () => {} }) {
  let last = { ok: false, why: 'Looking for Claude Code on this computer.', at: 0 }, checking = null; const live = new Set();
  const used = () => db.get('SELECT COUNT(*) n FROM spend WHERE day=?', today()).n, cap = () => db.setting('runCap', RUNS);
  const pause = () => { const p = db.setting('planPause', null); return p && p.until > Date.now() ? p : null; };
  const start = (bin, args, opt = {}) => { const work = join(dir, 'claude-work'); mkdirSync(work, { recursive: true, mode: 0o700 }); const c = spawn(bin, args, { cwd: work, env: { ...cleanEnv(env, bin), ENABLE_TOOL_SEARCH: 'false' }, stdio: ['pipe', 'pipe', 'pipe'], ...opt }); live.add(c); c.on('close', () => live.delete(c)); c.on('error', () => live.delete(c)); c.stdin.on('error', () => {}); return c; };
  const read = (bin, args) => new Promise(ok => { let s = ''; const c = start(bin, args, { timeout: 20e3 }); c.stdin.end(); c.stdout.on('data', d => { if (s.length < 2e4) s += d; }); c.stderr.resume(); c.on('error', () => ok('')); c.on('close', () => ok(s)); });

  async function look() {
    const bin = findClaude(env); if (!bin) return { ok: false, step: 'install', why: 'Claude Code is not on this computer yet. It runs the agents on your own Claude plan.' };
    const version = /(\d+\.\d+\.\d+)/.exec(await read(bin, ['--version']))?.[1]; if (!version) return { ok: false, step: 'install', why: 'Claude Code did not start. Install it again.' };
    if (older(version, NEED)) return { ok: false, step: 'update', version, why: `Claude Code ${version} is too old for this app. Update it to ${NEED} or newer.` };
    let s = {}; try { s = JSON.parse(await read(bin, ['auth', 'status'])); } catch { /* not signed in */ }
    if (!s.loggedIn) return { ok: false, step: 'login', version, why: 'Claude Code is here but not signed in. Sign in with your own Claude plan.' };
    if (s.authMethod !== 'claude.ai' || s.apiKeySource || s.apiProvider !== 'firstParty') return { ok: false, step: 'login', version, why: 'Claude Code is signed in with a paid API account, not with your Claude plan. The app does not use it, so nothing is charged. Sign in with your plan.' };
    return { ok: true, version, plan: String(s.subscriptionType ?? '').slice(0, 20), bin };
  }
  /** Looks again at most once a minute, unless asked to. The email in the answer is never kept. */
  const check = force => !force && Date.now() - last.at < 6e4 ? Promise.resolve(last) : checking ??= look().catch(e => ({ ok: false, why: String(e.message).slice(0, 200) })).then(v => { const was = last; last = { ...v, at: Date.now() }; if (was.ok !== last.ok || was.why !== last.why) onChange(); return last; }).finally(() => { checking = null; });

  function limits(i) {
    if (!i) return null; const over = i.isUsingOverage || i.overageInUse || i.rateLimitType === 'overage', extra = i.overageEnabled === true || (i.overageStatus && i.overageStatus !== 'rejected') || over, until = (i.resetsAt ? i.resetsAt * 1000 : 0) > Date.now() ? i.resetsAt * 1000 : Date.now() + 36e5;
    db.save('planUse', { at: now(), kind: i.rateLimitType ?? '', part: i.utilization ?? null, resets: i.resetsAt ? i.resetsAt * 1000 : null, extra: !!extra });
    if (i.status === 'rejected' || over) return { until, stop: true, why: `Your Claude plan has no included use left, so the agents stopped and nothing more is used. They can work again ${clock(until)}.` };
    /* With paid extra use switched on, the last part of the plan is left alone, so a run does not slide into it. */
    if (extra && i.utilization >= 0.9) return { until, stop: false, why: `Your Claude plan is nearly used up and paid extra use is switched on in your Claude account, so the agents wait. They can work again ${clock(until)}.` };
    return null;
  }

  /** ask({agent, system, prompt, files, web, box, on, signal}) gives {text, trail, usd, tokens, ids, model}. The box holds the agent's own tools. */
  async function ask({ agent, system, prompt, files = [], web = 0, box = null, on = () => {}, signal }) {
    const p = pause(); if (p) throw new Stop('plan', p.why); const c0 = await check(); if (!c0.ok) throw new Stop('key', c0.why); if (signal?.aborted) throw new Stop('stopped', 'You stopped it.');
    if (used() >= cap()) throw new Stop('budget', `The agents reached your limit of ${cap()} runs for today. Raise it in Settings or carry on tomorrow.`);
    const own = db.setting('runLimits', {})[agent]; if (own != null && db.get('SELECT COUNT(*) n FROM spend WHERE day=? AND agent=?', today(), agent).n >= own) throw new Stop('budget', `This agent reached its own limit of ${own} runs for today. You can change it under Usage.`);
    const model = MODELS[db.setting('model', MODEL)] ? db.setting('model', MODEL) : MODEL, row = db.insert('spend', { day: today(), agent, usd: 0, at: now(), model, tokens: 0 }), trail = [], ids = new Set();
    /* Claude Code gets the web search or nothing of its own, and the agent's few read-only tools from this app. Their address and secret go in a file that only this user can read, not on the command line. */
    const gear = box?.names?.length ? await box.start(trail, () => on({ trail })) : null, card = gear && join(dir, 'claude-work', `tools-${randomBytes(9).toString('hex')}.json`); if (gear) { mkdirSync(join(dir, 'claude-work'), { recursive: true, mode: 0o700 }); writeFileSync(card, JSON.stringify(gear), { mode: 0o600 }); }
    const may = [...(web ? ['WebSearch'] : []), ...(gear ? box.names.map(n => 'mcp__agency__' + n) : [])], tools = ['--tools', web ? 'WebSearch' : '', ...(gear ? ['--mcp-config', card] : []), ...(may.length ? ['--allowedTools', may.join(',')] : [])], sys = web ? `${system}\n\nUse WebSearch at most ${web} times. Only cite addresses that your searches, your tools or your task gave you.` : system;
    const c = start(c0.bin, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--no-chrome', '--permission-prompts', 'none', '--permission-mode', 'dontAsk', '--model', model, '--effort', 'medium', '--system-prompt', sys, ...tools]);
    let text = '', seen = '', done = null, wrong = null, err = '', used_ = ''; const kill = why => { wrong ??= why; c.kill('SIGTERM'); setTimeout(() => c.exitCode == null && c.signalCode == null && c.kill('SIGKILL'), 4000).unref(); };
    const halt = () => kill(new Stop('stopped', 'You stopped it.')); signal?.addEventListener('abort', halt, { once: true }); const slow = setTimeout(() => kill(new Stop('long', 'This took more than 10 minutes, so it was stopped. Try a smaller task.')), 6e5);
    c.stderr.on('data', d => { if (err.length < 2000) err += d; });
    const closed = new Promise((ok, no) => { c.on('error', no); c.on('close', ok); });
    createInterface({ input: c.stdout }).on('line', l => {
      let m; try { m = JSON.parse(l); } catch { return; }
      if (m.type === 'system' && m.subtype === 'init' && m.apiKeySource && m.apiKeySource !== 'none') return kill(new Stop('key', 'Claude Code wanted to use a paid key, so the app stopped it.'));
      if (gear && m.type === 'system' && m.subtype === 'init' && m.mcp_servers?.find(x => x.name === 'agency')?.status !== 'connected') { trail.push({ id: 'tools', tool: 'tools', q: 'Its own tools', at: now(), sites: [], error: 'unavailable', note: 'They did not connect, so it worked without them' }); on({ trail }); }
      if (m.type === 'rate_limit_event') { const w = limits(m.rate_limit_info); if (w) { db.save('planPause', { until: w.until, why: w.why }); onChange(); if (w.stop) kill(new Stop('plan', w.why)); } return; }
      if (m.type === 'stream_event' && !m.parent_tool_use_id) { const e = m.event; if (e?.type === 'message_start') text = ''; else if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') on({ text: text += e.delta.text }); return; }
      if (m.type === 'assistant' && !m.error && /^msg_/.test(m.message?.id ?? '')) { ids.add(m.message.id); used_ = m.message.model ?? used_; seen = m.message.content?.filter?.(b => b.type === 'text').map(b => b.text).join('') || seen; }
      if (readEvent(m, trail)) on({ trail });
      if (m.type === 'assistant' && m.error) wrong ??= explain(m.error, m.message?.content?.[0]?.text);
      if (m.type === 'result') { done = m; c.stdin.end(); }
    });
    /* client_composed keeps an @name or /word inside the task from being read as a file or a command. */
    c.stdin.write(JSON.stringify({ type: 'user', client_composed: true, parent_tool_use_id: null, message: { role: 'user', content: [...files, { type: 'text', text: prompt }] } }) + '\n');
    try { await closed; } catch (e) { throw new Stop('key', 'Claude Code could not start. ' + String(e.message).slice(0, 120)); } finally { clearTimeout(slow); signal?.removeEventListener('abort', halt); box?.stop?.(); if (card) try { unlinkSync(card); } catch { /* already gone */ } }
    const u = done?.usage ?? {}, tokens = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0); db.update('spend', row, { tokens });
    if (wrong && !(done && !done.is_error && wrong.code !== 'plan' && wrong.code !== 'stopped' && wrong.code !== 'key')) throw wrong;
    if (!done) throw new Stop('unknown', 'Claude Code stopped without an answer. ' + err.trim().slice(0, 200));
    if (done.is_error || done.subtype !== 'success') throw explain(done.api_error_status === 429 ? 'rate_limit' : done.subtype, done.result);
    if (done.stop_reason === 'refusal') throw new Stop('refusal', 'Claude declined this task. Try different words.');
    if (done.stop_reason === 'max_tokens') throw new Stop('long', 'The answer was cut off because it got too long. Try again.');
    return { text: done.result || seen || text, trail, usd: 0, tokens, ids: [...ids], model: used_ || model };
  }
  function explain(code, text = '') {
    const t = String(text).slice(0, 200);
    if (/authentication|oauth_org|verification|on_hold/.test(code)) { last.at = 0; return new Stop('key', 'Claude Code is not signed in any more. Sign in again with your Claude plan.'); }
    if (code === 'rate_limit' || /limit reached|hit your/i.test(t)) return new Stop('plan', `Claude says your plan's limit is reached. ${t}`.trim());
    if (code === 'billing_error') return new Stop('plan', 'Claude asked for payment, so the app stopped. Nothing is bought from here.');
    if (code === 'model_not_found') return new Stop('model', 'Your Claude plan does not have this model. Choose the other one in Settings.');
    if (code === 'overloaded' || code === 'server_error') return new Stop('busy', 'Claude is busy right now. Try again in a few minutes.');
    if (code === 'max_output_tokens') return new Stop('long', 'The answer was cut off because it got too long. Try again.');
    return new Stop('claude', `Claude Code returned an error. ${t || code}`);
  }
  try { for (const f of readdirSync(join(dir, 'claude-work'))) if (/^tools-[0-9a-f]+\.json$/.test(f)) unlinkSync(join(dir, 'claude-work', f)); } catch { /* nothing left over */ }
  return { by: 'claude', ask, check, used, cap, view: () => ({ ok: last.ok, step: last.step ?? null, why: pause()?.why ?? last.why ?? '', version: last.version ?? '', plan: last.plan ?? '', paused: !!pause(), use: db.setting('planUse', null) }), ready: () => last.ok && !pause(), close: () => { for (const c of live) c.kill('SIGTERM'); } };
}
