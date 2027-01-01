import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fetchUpdates, normalize, normalizeAll, parseFeatures } from '../src/plugstatus.mjs';
import { findProblems, fingerprint } from '../src/summary.mjs';
import { summarize } from '../src/grok.mjs';
import { formatDate, renderPage } from '../src/render.mjs';

const raw = JSON.parse(await readFile(new URL('./fixtures/updates.json', import.meta.url), 'utf8'));
const updates = normalizeAll(raw);
const tesla = updates[0];
const run = promisify(execFile);

// Test data only. These words were not written by Grok.
const good = (update) => ({
  headline: `Test headline for ${update.brand}`,
  summary: 'Test summary.',
  who: 'Test owners.',
  attention: 'worth_knowing',
  attention_reason: 'Test reason.',
  changes: [{ feature: 1, plain: 'Test change.' }],
  not_stated: '',
});
const reply = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const answer = (summary) => ({
  output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(summary) }] }],
});
const options = (fetchImpl) => ({ apiKey: 'test', fetchImpl, sleep: async () => {} });

test('reads PlugStatus records, newest first', () => {
  assert.deepEqual(updates.map((u) => u.id), ['tesla-2026-44-25-16', 'nio-cedar-2-0-0', 'tesla-4-64-0']);
  assert.equal(tesla.kind, 'self-driving');
  assert.equal(tesla.features.length, 5);
  assert.equal(tesla.features[3].name, 'Tap to Go');
});

test('handles entities, missing separators and bad records', () => {
  assert.deepEqual(parseFeatures('A &amp; B | it&#8217;s | fine\n\nAlone'), [
    { name: 'A & B', detail: 'it\u2019s | fine' }, { name: 'Alone', detail: '' },
  ]);
  assert.equal(normalize({ ...raw[0], link: 'javascript:alert(1)' }), null);
  assert.equal(normalize({ ...raw[0], meta: {} }), null);
  assert.throws(() => normalizeAll([{}]), /format may have changed/);
  assert.throws(() => normalizeAll({ code: 'error' }), /list/);
});

test('fetches every page of results', async () => {
  const seen = [];
  const result = await fetchUpdates({
    fetchImpl: async (url) => {
      seen.push(new URL(url).searchParams.get('page'));
      return reply([raw[seen.length - 1]], 200, { 'x-wp-totalpages': '3' });
    },
  });
  assert.deepEqual(seen, ['1', '2', '3']);
  assert.equal(result.length, 3);
});

test('accepts figures from the notes and rejects invented ones', () => {
  const nio = updates[1];
  assert.deepEqual(findProblems({ ...good(nio), summary: 'NIO claims 40% fewer interventions.' }, nio), []);
  assert.match(findProblems({ ...good(nio), summary: 'NIO claims 45% fewer.' }, nio)[0], /45/);
});

test('rejects unknown, repeated and missing features', () => {
  const change = (feature) => ({ feature, plain: 'x' });
  const check = (changes) => findProblems({ ...good(tesla), changes }, tesla);
  assert.match(check([change(9)])[0], /not in the notes/);
  assert.match(check([change(1), change(1)])[0], /twice/);
  assert.match(check([])[0], /empty/);
  assert.equal(findProblems(null, tesla).length, 1);
});

test('sends a structured request and reads the answer', async () => {
  let sent;
  const result = await summarize(tesla, options(async (url, init) => {
    sent = { url, body: JSON.parse(init.body), auth: init.headers.Authorization };
    return reply(answer(good(tesla)));
  }));
  assert.equal(sent.url, 'https://api.x.ai/v1/responses');
  assert.equal(sent.auth, 'Bearer test');
  assert.equal(sent.body.text.format.type, 'json_schema');
  assert.equal(result.headline, 'Test headline for Tesla');
});

test('asks again after a bad answer, then gives up', async () => {
  const bad = { ...good(tesla), headline: 'Saves 999 miles' };
  const bodies = [];
  const replies = [bad, good(tesla)];
  await summarize(tesla, options(async (_, init) => {
    bodies.push(JSON.parse(init.body));
    return reply(answer(replies.shift()));
  }));
  assert.match(bodies[1].input.at(-1).content, /999/);
  await assert.rejects(summarize(tesla, options(async () => reply(answer(bad)))), /rejected/);
});

test('retries busy errors but not a bad key', async () => {
  let calls = 0;
  await summarize(tesla, options(async () =>
    (++calls < 3 ? reply({}, 429, { 'retry-after': '1' }) : reply(answer(good(tesla))))));
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(
    summarize(tesla, options(async () => { calls++; return reply({}, 401); })),
    (error) => error.fatal && /401/.test(error.message),
  );
  assert.equal(calls, 1);
});

test('a change to the notes or model needs a new summary', () => {
  assert.notEqual(fingerprint(tesla, 'a'), fingerprint(tesla, 'b'));
  assert.notEqual(fingerprint(tesla, 'a'), fingerprint({ ...tesla, summary: 'new' }, 'a'));
});

test('escapes text from outside and always shows the driving warning', () => {
  const nasty = { ...tesla, title: '<img src=x onerror=alert(1)>', summary: '"><script>bad()</script>' };
  const html = renderPage([nasty], {});
  assert.ok(!html.includes('<img') && !html.includes('<script>bad'));
  assert.match(html, /Driver assistance changes/);
  const cached = { [tesla.id]: { model: 'm', summary: { ...good(tesla), attention: 'routine' } } };
  assert.match(renderPage([tesla], cached), /Driver assistance changes/);
  assert.equal(formatDate('2026-12-30'), 'Dec 30, 2026');
});

test('full build: summarizes once, then reuses the saved answers', async (t) => {
  let calls = 0;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls++;
    const notes = JSON.parse(JSON.parse(body).input[1].content);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(answer(good(notes))));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const dir = await mkdtemp(join(tmpdir(), 'ev-'));
  const build = (key) => run(process.execPath, ['src/cli.mjs', '--file', 'test/fixtures/updates.json',
    '--cache', join(dir, 'cache.json'), '--out', join(dir, 'dist')], {
    cwd: new URL('..', import.meta.url),
    env: { PATH: process.env.PATH, XAI_API_KEY: key, XAI_BASE_URL: `http://127.0.0.1:${server.address().port}` },
  });
  const first = await build('');
  assert.match(first.stdout, /with 0 Grok summaries/);
  assert.equal(calls, 0);
  await build('test');
  const again = await build('test');
  assert.equal(calls, 3);
  assert.match(again.stdout, /0 need a summary[\s\S]*with 3 Grok summaries/);
  assert.match(await readFile(join(dir, 'dist/index.html'), 'utf8'), /Test headline for NIO/);
});
