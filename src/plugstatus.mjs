// Reads software updates from the PlugStatus WordPress REST API.
export const SOURCE_URL =
  'https://plugstatus.com/wp-json/wp/v2/ps_software?per_page=100&_embed=wp:term';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
  });
}

// Each line looks like "Feature name | What it does".
export function parseFeatures(raw) {
  return String(raw ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const at = line.indexOf('|');
      if (at < 0) return { name: decodeEntities(line), detail: '' };
      return {
        name: decodeEntities(line.slice(0, at).trim()),
        detail: decodeEntities(line.slice(at + 1).trim()),
      };
    });
}

function safeLink(link) {
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && url.hostname === 'plugstatus.com' ? url.href : null;
  } catch {
    return null;
  }
}

// Returns null for a record that is missing something the page cannot do without.
export function normalize(item) {
  const terms = (item?._embedded?.['wp:term'] ?? []).flat();
  const brand = terms.find((t) => t?.taxonomy === 'ps_brand');
  const kind = terms.find((t) => t?.taxonomy === 'ps_software_kind');
  const meta = item?.meta ?? {};
  const update = {
    id: String(item?.slug ?? ''),
    link: safeLink(item?.link),
    title: decodeEntities(item?.title?.rendered),
    brand: decodeEntities(brand?.name),
    kind: String(kind?.slug ?? 'car'),
    kindName: decodeEntities(kind?.name ?? 'Car Updates'),
    version: decodeEntities(meta.ps_version),
    released: String(meta.ps_release_date ?? ''),
    summary: decodeEntities(meta.ps_summary),
    features: parseFeatures(meta.ps_features),
  };
  const usable =
    update.id && update.link && update.brand && update.version &&
    /^\d{4}-\d{2}-\d{2}$/.test(update.released) &&
    (update.summary || update.features.length);
  return usable ? update : null;
}

export function normalizeAll(items) {
  if (!Array.isArray(items)) throw new Error('PlugStatus did not return a list of updates');
  const updates = items.map(normalize).filter(Boolean);
  if (items.length && !updates.length) {
    throw new Error('No usable updates found. The PlugStatus data format may have changed');
  }
  return updates.sort(
    (a, b) => b.released.localeCompare(a.released) || a.id.localeCompare(b.id),
  );
}

export async function fetchUpdates({ url = SOURCE_URL, fetchImpl = fetch } = {}) {
  const items = [];
  for (let page = 1, pages = 1; page <= pages && page <= 20; page++) {
    const res = await fetchImpl(`${url}&page=${page}`, {
      headers: { 'User-Agent': 'ev-update-summarizer (+https://github.com/dezz26/ev-update-summarizer)' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`PlugStatus returned HTTP ${res.status}`);
    pages = Number(res.headers.get('x-wp-totalpages')) || 1;
    const batch = await res.json();
    if (!Array.isArray(batch)) throw new Error('PlugStatus did not return a list of updates');
    items.push(...batch);
  }
  return normalizeAll(items);
}
