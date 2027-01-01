// Small client for the Grok Responses API, with structured output.
import { SYSTEM_PROMPT, schema, userPrompt, findProblems } from './summary.mjs';

export const DEFAULT_MODEL = 'grok-4.7';
const DEFAULT_BASE_URL = 'https://api.x.ai/v1';

export class GrokError extends Error {
  constructor(message, { fatal = false } = {}) {
    super(message);
    this.fatal = fatal; // true when trying other updates would fail the same way
  }
}

export function outputText(response) {
  for (const item of response?.output ?? []) {
    if (item?.type !== 'message') continue;
    for (const part of item.content ?? []) {
      if (part?.type === 'output_text' && part.text) return part.text;
    }
  }
  throw new GrokError('Grok returned no text');
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callGrok(input, { apiKey, model, baseUrl, fetchImpl, sleep, attempts = 4 }) {
  let last;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let res;
    try {
      res = await fetchImpl(`${baseUrl}/responses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          input,
          text: { format: { type: 'json_schema', name: 'ev_update_summary', schema, strict: true } },
        }),
        signal: AbortSignal.timeout(180_000),
      });
      if (res.ok) return await res.json();
    } catch (error) {
      last = new GrokError(`Could not reach Grok: ${error.message}`);
      if (attempt < attempts) await sleep(1000 * 2 ** (attempt - 1));
      continue;
    }
    // The body is left out of the message, because workflow logs here are public.
    await res.body?.cancel();
    last = new GrokError(`Grok returned HTTP ${res.status}`, {
      fatal: [400, 401, 402, 403, 404].includes(res.status),
    });
    if (res.status !== 429 && res.status < 500) throw last;
    const asked = Number(res.headers.get('retry-after')) * 1000;
    if (attempt < attempts) await sleep(Math.min(asked || 1000 * 2 ** (attempt - 1), 60_000));
  }
  throw last;
}

export async function summarize(update, options) {
  const settings = {
    model: DEFAULT_MODEL, baseUrl: DEFAULT_BASE_URL, fetchImpl: fetch, sleep: wait, ...options,
  };
  const input = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userPrompt(update) },
  ];
  let problems = [];
  for (let round = 1; round <= 2; round++) {
    const text = outputText(await callGrok(input, settings));
    let summary;
    try {
      summary = JSON.parse(text);
      problems = findProblems(summary, update);
    } catch {
      problems = ['the answer was not valid JSON'];
    }
    if (!problems.length) return summary;
    input.push(
      { role: 'assistant', content: text },
      { role: 'user', content: `Fix these problems and answer again: ${problems.join('; ')}.` },
    );
  }
  throw new GrokError(`Summary rejected: ${problems.join('; ')}`);
}
