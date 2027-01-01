const q = document.getElementById('q');
const brand = document.getElementById('brand');
const kind = document.getElementById('kind');
const count = document.getElementById('count');
const empty = document.getElementById('empty');
const cards = [...document.querySelectorAll('.update')];

function apply() {
  const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const card of cards) {
    const match =
      (!brand.value || card.dataset.brand === brand.value) &&
      (!kind.value || card.dataset.kind === kind.value) &&
      words.every((word) => card.dataset.search.includes(word));
    card.hidden = !match;
    if (match) shown++;
  }
  count.textContent = `${shown} ${shown === 1 ? 'update' : 'updates'}`;
  empty.hidden = shown > 0;
}
for (const control of [q, brand, kind]) control.addEventListener('input', apply);
apply();
