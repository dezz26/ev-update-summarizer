// Builds the static page. Everything from outside is escaped before it joins the HTML.
import { ATTENTION } from './summary.mjs';

const LABELS = {
  routine: 'Routine update',
  worth_knowing: 'Worth knowing',
  read_first: 'Read before you drive',
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const e = escapeHtml;

export function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function notes(update) {
  return `<ul class="notes">${update.features
    .map((f) => `<li><strong>${e(f.name)}</strong>${f.detail ? ` ${e(f.detail)}` : ''}</li>`)
    .join('')}</ul>`;
}

function card(update, entry) {
  const s = entry?.summary;
  const level = ATTENTION.includes(s?.attention) ? s.attention : 'routine';
  const search = [update.brand, update.version, update.title, update.summary, s?.headline, s?.summary,
    ...update.features.map((f) => f.name)].join(' ').toLowerCase();
  const safety = update.kind === 'self-driving'
    ? `<p class="safety"><strong>Driver assistance changes.</strong> Keep watching the road, and read the maker's own notes before you use them.</p>`
    : '';
  const body = s
    ? `<h2>${e(s.headline)}</h2>
<p class="level ${level}">${LABELS[level]}</p>
<p class="lead">${e(s.summary)}</p>
${safety}
<dl><dt>Who gets it</dt><dd>${e(s.who)}</dd><dt>Why this label</dt><dd>${e(s.attention_reason)}</dd>${
      s.not_stated ? `<dt>Not in the notes</dt><dd>${e(s.not_stated)}</dd>` : ''}</dl>
${s.changes.length ? `<h3>What changes for you</h3><ul class="changes">${s.changes
      .map((c) => `<li><strong>${e(update.features[c.feature - 1]?.name)}</strong><span>${e(c.plain)}</span></li>`)
      .join('')}</ul>` : ''}
<details><summary>Compare with the original notes</summary><p>${e(update.summary)}</p>${notes(update)}</details>
<p class="credit">Summary by ${e(entry.model)}. Checked against the notes for made-up features and numbers.</p>`
    : `<h2>${e(update.title || `${update.brand} ${update.version}`)}</h2>
<p class="level pending">Original notes</p>
<p class="lead">${e(update.summary)}</p>
${safety}${notes(update)}
<p class="credit">No Grok summary for this update yet.</p>`;
  return `<article class="update" id="${e(update.id)}" data-brand="${e(update.brand)}" data-kind="${e(update.kind)}" data-search="${e(search)}">
<div class="tag"><b>${e(update.brand)}</b><span class="version">${e(update.version)}</span><time datetime="${e(update.released)}">${formatDate(update.released)}</time><span>${e(update.kindName)}</span><a href="${e(update.link)}">View on PlugStatus</a></div>
<div class="body">${body}</div></article>`;
}

const options = (pairs) =>
  pairs.map(([value, label]) => `<option value="${e(value)}">${e(label)}</option>`).join('');

export function renderPage(updates, cache) {
  const brands = [...new Set(updates.map((u) => u.brand))].sort().map((b) => [b, b]);
  const kinds = [...new Map(updates.map((u) => [u.kind, u.kindName]))].sort();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'">
<meta name="description" content="Electric vehicle software updates explained in plain English.">
<title>EV updates in plain English</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="style.css">
</head>
<body>
<header>
<div class="intro"><h1>EV updates in plain English</h1>
<p>What the latest car software changes, who gets it, and what to read before you drive.</p></div>
<svg viewBox="0 0 560 220" aria-hidden="true"><path class="road" d="M0 178h560v42H0z"/><path class="dash" d="M20 200h70m50 0h70m50 0h70m50 0h70m50 0h60"/><path class="post" d="M462 60q0-14 14-14h36q14 0 14 14v118h-64z"/><path class="screen" d="M474 60h40v30h-40z"/><path class="cable" d="M462 112c-40 0-20 54-62 30"/><path class="car" d="M58 158c0-28 12-36 54-42 34-36 62-50 118-50 50 0 78 18 108 48 44 4 64 14 64 42v10H58z"/><path class="glass" d="M138 114c26-24 46-32 82-32v32zM232 82c34 0 54 10 78 32h-78z"/><path class="lamp" d="M380 126l20 8v8h-20zM60 138h18v8H59z"/><circle class="tyre" cx="128" cy="164" r="28"/><circle class="hub" cx="128" cy="164" r="12"/><circle class="tyre" cx="334" cy="164" r="28"/><circle class="hub" cx="334" cy="164" r="12"/></svg>
</header>
<main>
<div class="filters" role="search">
<label for="q">Search<input id="q" type="search" autocomplete="off"></label>
<label for="brand">Brand<select id="brand"><option value="">All brands</option>${options(brands)}</select></label>
<label for="kind">Type<select id="kind"><option value="">All types</option>${options(kinds)}</select></label>
<p id="count" aria-live="polite">${updates.length} updates</p>
</div>
${updates.map((u) => card(u, cache[u.id])).join('\n')}
<p id="empty" hidden>No updates match. Clear the search or pick another brand.</p>
</main>
<footer><p>Release notes come from <a href="https://plugstatus.com/software/">PlugStatus</a>. Summaries are written by AI and can be wrong, so check the maker's own notes before you rely on them. This project is independent of the car makers and of Grok.</p>
<p><a href="https://github.com/dezz26/ev-update-summarizer">Source code</a></p></footer>
<script src="app.js"></script>
</body>
</html>
`;
}
