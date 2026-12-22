/* Runs one agent once with Claude, records every search and page it really used, and guards the budget. */
import Anthropic from '@anthropic-ai/sdk';
import { now, today } from './db.js';

/* US dollars for a million tokens: in, out, cache read. Checked 22 December 2026 at platform.claude.com/docs/en/about-claude/pricing */
export const MODELS = {
  'claude-opus-5-6': { name: 'Opus 5.6', in: 4, out: 20, read: 0.2, note: 'Best work' },
  'claude-sonnet-5-6': { name: 'Sonnet 5.6', in: 2, out: 10, read: 0.1, note: 'Half the price' },
};
const SEARCH_USD = 0.01, MAX_OUT = 12000;
export class Stop extends Error { constructor(code, message) { super(message); this.code = code; } }

export const cost = (u, model) => {
  const p = MODELS[model] ?? MODELS['claude-opus-5-6'];
  return ((u.input_tokens ?? 0) * p.in + (u.cache_creation_input_tokens ?? 0) * p.in * 1.25 + (u.cache_read_input_tokens ?? 0) * p.read + (u.output_tokens ?? 0) * p.out) / 1e6 + (u.server_tool_use?.web_search_requests ?? 0) * SEARCH_USD;
};

/** Finds the JSON object in a reply. */
export function readJson(text) {
  const t = String(text), tries = [t, ...[...t.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map(m => m[1]), t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)];
  for (const x of tries) try { const v = JSON.parse(x); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* next */ }
  return null;
}

export function makeClaude({ db, key, client }) {
  let held = 0;
  const spent = () => db.get('SELECT COALESCE(SUM(usd),0) s FROM spend WHERE day=?', today()).s;
  const cap = () => db.setting('cap', 3);
  function reserve(usd) {
    if (spent() + held + usd > cap()) throw new Stop('budget', `Today's Claude budget of $${cap().toFixed(2)} is nearly used, so the agents stopped. Raise it in Settings or carry on tomorrow.`);
    held += usd; let open = true;
    return () => { if (open) { open = false; held -= usd; } };
  }
  const connect = () => {
    if (client) return client;
    const apiKey = key(); if (!apiKey) throw new Stop('key', 'Add your Claude key in Settings, then the agents can start.');
    return new Anthropic({ apiKey, maxRetries: 3, timeout: 10 * 60e3 });
  };

  /** ask({agent, system, prompt, files, web, on, signal}) gives {text, trail, usd, tokens}. */
  async function ask({ agent, system, prompt, files = [], web = 0, on = () => {}, signal }) {
    const c = connect(), model = db.setting('model', 'claude-opus-5-6'), p = MODELS[model] ?? MODELS['claude-opus-5-6'];
    const own = db.setting('limits', {})[agent], used = own == null ? 0 : db.get('SELECT COALESCE(SUM(usd),0) t FROM spend WHERE day=? AND agent=?', today(), agent).t; if (own != null && used >= own) throw new Stop('budget', `This agent reached its own limit of $${own} for today. You can change it under Usage.`);
    const top = db.setting('monthCap', 0); if (top && db.get("SELECT COALESCE(SUM(usd),0) t FROM spend WHERE day LIKE ? || '%'", today().slice(0, 7)).t >= top) throw new Stop('budget', `The limit of $${top} for this month is reached. You can change it under Usage.`);
    const messages = [{ role: 'user', content: files.length ? [...files, { type: 'text', text: prompt }] : prompt }], trail = [], total = { usd: 0, tokens: 0, ids: [], model: '' };
    let text = '', container;
    for (let turn = 0; turn < 6; turn++) {
      const release = reserve(((prompt.length + system.length) / 3 + files.reduce((s, f) => s + (f.type === 'image' ? 2000 : f.source.data.length / 12), 0) + web * 15000) * p.in / 1e6 + MAX_OUT * p.out / 1e6 + web * SEARCH_USD);
      let msg;
      try {
        const stream = c.beta.messages.stream({
          model, max_tokens: MAX_OUT, system, messages, output_config: { effort: 'medium' },
          betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
          ...(web ? { tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: web }] } : {}), ...(container ? { container } : {}),
        }, { signal });
        stream.on('text', d => { text += d; on({ text }); });
        stream.on('contentBlock', b => { if (readBlock(b, trail)) on({ trail }); });
        msg = await stream.finalMessage();
      } catch (e) { throw explain(e); }
      finally { release(); if (msg) { const usd = cost(msg.usage, model); total.usd += usd; total.tokens += (msg.usage.input_tokens ?? 0) + (msg.usage.output_tokens ?? 0); db.insert('spend', { day: today(), agent, usd, at: now(), model, tokens: (msg.usage.input_tokens ?? 0) + (msg.usage.output_tokens ?? 0) }); } }
      if (msg.id) total.ids.push(msg.id); total.model = msg.model ?? model; if (msg.container?.id) container = msg.container.id;
      if (msg.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: msg.content }); continue; }
      if (msg.stop_reason === 'refusal') throw new Stop('refusal', 'Claude declined this task. Try different words.');
      if (msg.stop_reason === 'max_tokens') throw new Stop('long', 'The answer was cut off because it got too long. Try again.');
      return { text, trail, ...total };
    }
    throw new Stop('long', 'The research took too many rounds. Try a narrower request.');
  }
  return { by: 'claude', ask, spent, cap, held: () => held };
}

/** Adds a real search, or the pages it really returned, to the trail. */
export function readBlock(b, trail) {
  if (b.type === 'server_tool_use' && b.name === 'web_search' && b.input?.query) { trail.push({ id: b.id, q: String(b.input.query).slice(0, 200), at: now(), sites: [] }); return true; }
  if (b.type === 'web_search_tool_result') {
    const s = trail.find(t => t.id === b.tool_use_id); if (!s) return false;
    if (Array.isArray(b.content)) s.sites = b.content.filter(r => /^https?:\/\//.test(r.url ?? '')).slice(0, 12).map(r => ({ url: r.url.slice(0, 600), title: String(r.title ?? '').slice(0, 200), age: r.page_age ?? null }));
    else s.error = String(b.content?.error_code ?? 'unavailable');
    return true;
  }
  return false;
}
function explain(e) {
  if (e instanceof Stop) return e;
  if (e instanceof Anthropic.APIUserAbortError) return new Stop('stopped', 'You stopped it.');
  if (e instanceof Anthropic.AuthenticationError) return new Stop('key', 'Claude did not accept the key. Check it in Settings.');
  if (e instanceof Anthropic.PermissionDeniedError) return new Stop('key', 'This Claude key may not use this model.');
  if (e instanceof Anthropic.RateLimitError) return new Stop('busy', 'Claude is limiting requests on your account right now. Try again in a few minutes.');
  if (e instanceof Anthropic.APIConnectionError) return new Stop('offline', 'Could not reach Claude. Check the internet connection.');
  if (e instanceof Anthropic.APIError) return new Stop('claude', /credit balance/i.test(e.message) ? 'Your Claude account has no credit left. Add credit in the Claude Console.' : `Claude returned an error (${e.status ?? 'unknown'}). ${String(e.message).slice(0, 200)}`);
  return new Stop('unknown', String(e?.message ?? e).slice(0, 300));
}
