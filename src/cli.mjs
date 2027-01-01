// Fetch updates, summarize the new ones, write the site to dist/.
import { cp, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { fetchUpdates, normalizeAll } from './plugstatus.mjs';
import { DEFAULT_MODEL, summarize } from './grok.mjs';
import { findProblems, fingerprint } from './summary.mjs';
import { renderPage } from './render.mjs';

const { values: args } = parseArgs({
  options: {
    file: { type: 'string' }, // read updates from a saved JSON file instead of the web
    cache: { type: 'string', default: 'data/summaries.json' },
    out: { type: 'string', default: 'dist' },
  },
});

async function readCache(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error(`Could not read ${path}: ${error.message}`);
  }
}

async function saveCache(path, cache) {
  const sorted = Object.fromEntries(Object.entries(cache).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(`${path}.tmp`, `${JSON.stringify(sorted, null, 2)}\n`);
  await rename(`${path}.tmp`, path);
}

const updates = args.file
  ? normalizeAll(JSON.parse(await readFile(args.file, 'utf8')))
  : await fetchUpdates();
const cache = await readCache(args.cache);
const apiKey = process.env.XAI_API_KEY;
const model = process.env.GROK_MODEL || DEFAULT_MODEL;
const limit = Number(process.env.MAX_NEW_SUMMARIES || 25);
if (!Number.isInteger(limit) || limit < 0) throw new Error('MAX_NEW_SUMMARIES must be a whole number');

const stale = updates.filter((u) => cache[u.id]?.fingerprint !== fingerprint(u, model));
console.log(`${updates.length} updates, ${stale.length} need a summary`);

let made = 0;
let failed = 0;
if (!apiKey) {
  if (stale.length) console.log('XAI_API_KEY is not set, so no new summaries were requested');
} else {
  for (const update of stale.slice(0, limit)) {
    try {
      const summary = await summarize(update, {
        apiKey, model, ...(process.env.XAI_BASE_URL && { baseUrl: process.env.XAI_BASE_URL }),
      });
      cache[update.id] = { fingerprint: fingerprint(update, model), model, summary };
      await saveCache(args.cache, cache); // saved each time, so a crash never pays twice
      made++;
      console.log(`Summarized ${update.id}`);
    } catch (error) {
      failed++;
      console.error(`Skipped ${update.id}: ${error.message}`);
      if (error.fatal) break;
    }
  }
}

// An old summary is shown only while it still fits the current notes.
const usable = {};
for (const u of updates) {
  if (cache[u.id] && !findProblems(cache[u.id].summary, u).length) usable[u.id] = cache[u.id];
}
await mkdir(args.out, { recursive: true });
await cp('site', args.out, { recursive: true });
await writeFile(`${args.out}/index.html`, renderPage(updates, usable));
console.log(`Wrote ${args.out}/index.html with ${Object.keys(usable).length} Grok summaries`);
if (failed && !made) process.exitCode = 1;
