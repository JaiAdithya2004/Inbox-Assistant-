import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Call {
  label: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  ms: number;
  cached: boolean;
}

export interface Llm {
  name: string;
  calls: Call[];
  json(system: string, user: string, schema: unknown, label: string): Promise<unknown>;
}

interface Target { provider: 'gemini' | 'ollama'; model: string }
interface Reply { text: string; input_tokens: number; output_tokens: number }

const CACHE = join(import.meta.dirname, '..', '..', 'llm-cache');

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(600_000),
    });
    if (res.ok) return res.json();
    // Free tiers rate-limit and models get briefly overloaded; wait and try again.
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 5000 * 2 ** attempt));
      continue;
    }
    throw new Error(`${res.status} from ${new URL(url).host}: ${(await res.text()).slice(0, 300)}`);
  }
}

async function gemini(model: string, system: string, user: string, schema: unknown): Promise<Reply> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const data = await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { 'x-goog-api-key': key },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', responseJsonSchema: schema },
    },
  );
  const usage = data.usageMetadata ?? {};
  return {
    text: (data.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join(''),
    input_tokens: usage.promptTokenCount ?? 0,
    output_tokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0),
  };
}

async function ollama(model: string, system: string, user: string, schema: unknown): Promise<Reply> {
  const base = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
  const data = await post(`${base}/api/chat`, {}, {
    model,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    format: schema,
    stream: false,
    think: false,
    options: { temperature: 0, num_ctx: 4096 },
  }).catch((err) => {
    throw new Error(`Ollama call failed (is it running, and have you run "ollama pull ${model}"?): ${err.message}`);
  });
  return { text: data.message.content, input_tokens: data.prompt_eval_count ?? 0, output_tokens: data.eval_count ?? 0 };
}

/**
 * Responses are cached on disk by a hash of the whole request, so a fresh clone reproduces
 * the committed results with no key and no local model.
 */
export function createLlm(options: { useCache?: boolean } = {}): Llm {
  const useCache = options.useCache ?? true;
  const gem: Target = { provider: 'gemini', model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' };
  const local: Target = { provider: 'ollama', model: process.env.OLLAMA_MODEL || 'qwen3.5:4b' };
  const forced = process.env.LLM_PROVIDER;
  if (forced && forced !== 'gemini' && forced !== 'ollama') throw new Error(`Unknown LLM_PROVIDER "${forced}"`);
  const live = forced ? (forced === 'gemini' ? gem : local) : process.env.GEMINI_API_KEY ? gem : local;
  // Without a key, a cached Gemini answer is still usable.
  const lookup = !forced && live === local ? [local, gem] : [live];
  const calls: Call[] = [];

  const pathFor = (t: Target, system: string, user: string, schema: unknown) =>
    join(CACHE, `${createHash('sha256').update(JSON.stringify([t.provider, t.model, system, user, schema])).digest('hex').slice(0, 24)}.json`);

  return {
    name: `${live.provider}:${live.model}`,
    calls,
    async json(system, user, schema, label) {
      if (useCache) {
        for (const t of lookup) {
          const path = pathFor(t, system, user, schema);
          if (!existsSync(path)) continue;
          const hit = JSON.parse(readFileSync(path, 'utf8'));
          calls.push({ ...hit.call, label, cached: true });
          return JSON.parse(hit.text);
        }
      }
      const started = Date.now();
      const reply = await (live.provider === 'gemini' ? gemini : ollama)(live.model, system, user, schema);
      const call: Call = {
        label,
        model: `${live.provider}:${live.model}`,
        input_tokens: reply.input_tokens,
        output_tokens: reply.output_tokens,
        ms: Date.now() - started,
        cached: false,
      };
      calls.push(call);
      const parsed = JSON.parse(reply.text);
      if (useCache) {
        mkdirSync(CACHE, { recursive: true });
        writeFileSync(pathFor(live, system, user, schema), JSON.stringify({ call, text: reply.text }, null, 2));
      }
      return parsed;
    },
  };
}
