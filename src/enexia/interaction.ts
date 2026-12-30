// Presentation helpers. Always filter the host's already-authorized collection.
function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ', 'd');
}

export function matchesFilter(value: string, query: string) {
  const haystack = normalize(value);
  return normalize(query).trim().split(/\s+/).every(term => haystack.includes(term));
}

// Arrows move focus only. Activation remains an explicit click, Enter or Space.
export function choiceIndex(key: string, index: number, length: number, rtl = false) {
  if (index < 0 || index >= length) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  const step = (key === 'ArrowRight') !== rtl ? 1 : -1;
  return (index + step + length) % length;
}
