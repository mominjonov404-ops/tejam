import { LANG_KEY } from './config.js';

const SUPPORTED = ['uz', 'ru'];
let dict = {};
let current = 'uz';

function readStored(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStored(key, value) {
  try { localStorage.setItem(key, value); } catch { /* private mode: keep in memory only */ }
}

export function detectLang() {
  const stored = readStored(LANG_KEY);
  if (SUPPORTED.includes(stored)) return stored;
  return (navigator.language || '').toLowerCase().startsWith('ru') ? 'ru' : 'uz';
}

export async function loadLang(lang) {
  const safe = SUPPORTED.includes(lang) ? lang : 'uz';
  const res = await fetch(`locales/${safe}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error('locale_load_failed');
  dict = await res.json();
  current = safe;
  document.documentElement.lang = safe;
  writeStored(LANG_KEY, safe);
  return safe;
}

export function getLang() {
  return current;
}

export function t(key, vars = {}) {
  let text = dict[key] ?? key;
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}

// Static strings tagged with data-i18n / data-i18n-placeholder / data-i18n-aria.
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
}
