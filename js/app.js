import { sb } from './supabase.js';
import { THEME_KEY } from './config.js';
import { t, getLang, applyI18n, detectLang, loadLang } from './i18n.js';
import { state, isLoggedIn, loadSession, renderAuth, mountAuth, signOut } from './auth.js';
import { telegramLogin, telegramInitData } from './tg.js';
import { viewHome, viewCatalog, viewTejam, viewProduct, viewFavorites } from './products.js';
import { viewCart, viewCheckout, viewOrders, viewOrderDetail, cartCount, updateCartBadge } from './orders.js';
import { viewSeller } from './seller.js';
import { viewAdmin } from './admin.js';
import { icon, esc, formatDate, toast, errText, emptyState } from './utils.js';
import { initMotion } from './motion.js';

// ---------- Theme ----------
function storedTheme() {
  try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch { return 'auto'; }
}
function applyTheme(mode) {
  const root = document.documentElement;
  if (mode === 'light' || mode === 'dark') root.dataset.theme = mode;
  else delete root.dataset.theme;
}
function isDarkNow() {
  const explicit = document.documentElement.dataset.theme;
  if (explicit) return explicit === 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}
function toggleTheme() {
  const next = isDarkNow() ? 'light' : 'dark';
  try { localStorage.setItem(THEME_KEY, next); } catch { /* keep for this page only */ }
  applyTheme(next);
  renderChrome();
}

// ---------- Chrome (header + tab bar) ----------
let unreadCount = 0;

async function refreshUnread() {
  unreadCount = 0;
  if (isLoggedIn()) {
    const { count } = await sb.from('tj_notifications').select('id', { count: 'exact', head: true })
      .eq('user_id', state.user.id).eq('is_read', false);
    unreadCount = count || 0;
  }
  renderChrome();
}

function renderChrome() {
  const lang = getLang();
  const dark = isDarkNow();
  const top = document.getElementById('topbar');
  top.innerHTML = `
    <a class="brand" href="#/" aria-label="${t('app.name')}">
      <span class="brand-mark">${icon('leaf', 20)}</span><span>${t('app.name')}</span>
    </a>
    <div class="topbar-actions">
      ${isLoggedIn() ? `
        <a class="icon-btn" href="#/account" aria-label="${t('account.notifications')}">
          ${icon('bell', 20)}${unreadCount ? `<span class="badge-dot">${unreadCount}</span>` : ''}
        </a>` : ''}
      <button class="icon-btn" id="theme-btn" aria-label="${t('account.theme')}">${icon(dark ? 'sun' : 'moon', 20)}</button>
      <button class="icon-btn" id="lang-btn" aria-label="${t('account.language')}" style="font-weight:800;font-size:13px">${lang.toUpperCase()}</button>
      <a class="icon-btn" href="#/cart" aria-label="${t('nav.cart')}">${icon('cart', 20)}<span class="badge-dot hidden" id="cart-badge">0</span></a>
    </div>`;
  top.querySelector('#theme-btn').addEventListener('click', toggleTheme);
  top.querySelector('#lang-btn').addEventListener('click', () => setLanguage(getLang() === 'uz' ? 'ru' : 'uz'));

  const tabs = [
    ['#/', 'home', 'nav.home', ['/']],
    ['#/catalog', 'grid', 'nav.catalog', ['catalog']],
    ['#/tejam', 'leaf', 'nav.tejam', ['tejam']],
    ['#/cart', 'cart', 'nav.cart', ['cart', 'checkout']],
    ['#/account', 'user', 'nav.account', ['account', 'orders', 'favorites', 'seller', 'admin', 'auth']],
  ];
  const current = currentSection();
  document.getElementById('tabbar').innerHTML = tabs.map(([href, ic, label, sections]) => `
    <a class="tab ${sections.includes(current) ? 'active' : ''}" href="${href}" ${sections.includes(current) ? 'aria-current="page"' : ''}>
      ${icon(ic, 22)}<span>${t(label)}</span>${ic === 'cart' ? '<span class="badge-dot hidden" id="cart-badge-tab">0</span>' : ''}
    </a>`).join('');
  updateCartBadge();
  const n = cartCount();
  document.querySelectorAll('#cart-badge, #cart-badge-tab').forEach((el) => { el.textContent = String(n); el.classList.toggle('hidden', n === 0); });
}

async function setLanguage(lang) {
  try {
    await loadLang(lang);
  } catch (err) {
    toast(errText(err), 'err');
    return;
  }
  applyI18n();
  if (isLoggedIn()) sb.from('tj_profiles').update({ language: lang }).eq('id', state.user.id).then(() => {});
  renderChrome();
  render();
}

// ---------- Router ----------
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [pathPart, query = ''] = raw.split('?');
  const path = pathPart.replace(/\/+$/, '') || '/';
  return { path, params: new URLSearchParams(query) };
}

function currentSection() {
  const { path } = parseHash();
  const seg = path.split('/').filter(Boolean);
  if (!seg.length) return '/';
  return seg[0];
}

let renderToken = 0;

async function render() {
  const token = ++renderToken;
  const { path, params } = parseHash();
  const seg = path.split('/').filter(Boolean);
  const app = document.getElementById('app');
  // A fresh node per navigation: late responses from an older route write into a detached node.
  const view = document.createElement('div');
  view.className = 'route';
  app.replaceChildren(view);
  renderChrome();
  window.scrollTo(0, 0);
  app.focus({ preventScroll: true });

  const guard = (fn) => async (...a) => { if (token === renderToken) await fn(...a); };
  try {
    const head = seg[0] || '';
    if (!head) return await guard(viewHome)(view);
    if (head === 'catalog') return await guard(viewCatalog)(view, params);
    if (head === 'tejam') return await guard(viewTejam)(view);
    if (head === 'product' && seg[1]) return await guard(viewProduct)(view, seg[1]);
    if (head === 'favorites') return requireLogin(view, () => guard(viewFavorites)(view));
    if (head === 'cart') return await guard(viewCart)(view);
    if (head === 'checkout') return await guard(viewCheckout)(view);
    if (head === 'orders' && seg[1]) return requireLogin(view, () => guard(viewOrderDetail)(view, seg[1]));
    if (head === 'orders') return requireLogin(view, () => guard(viewOrders)(view));
    if (head === 'seller') return await guard(viewSeller)(view);
    if (head === 'admin') return await guard(viewAdmin)(view);
    if (head === 'auth') return renderAuthRoute(view, params);
    if (head === 'account') return await guard(viewAccount)(view);
    view.innerHTML = emptyState('alert', t('product.not_found'));
  } catch (err) {
    if (token === renderToken) view.innerHTML = `<div class="notice danger">${esc(errText(err))}</div>`;
  }
}

function requireLogin(view, next) {
  if (isLoggedIn()) return next();
  location.hash = '#/auth?tab=login';
  toast(t('auth.login_required'), 'err');
}

function renderAuthRoute(view, params) {
  const tab = params.get('tab') === 'register' ? 'register' : 'login';
  const role = params.get('role') === 'seller' ? 'seller' : 'customer';
  if (isLoggedIn()) { location.hash = '#/account'; return; }
  view.classList.add('view');
  view.innerHTML = renderAuth(role, tab);
  applyI18n(view);
  mountAuth(view, {
    tab,
    role,
    onDone: async () => {
      await loadSession();
      renderChrome();
      location.hash = '#/account';
      refreshUnread();
    },
  });
}

// ---------- Account ----------
async function viewAccount(view) {
  if (!isLoggedIn()) { renderAuthRoute(view, new URLSearchParams('tab=login')); return; }
  const p = state.profile || {};
  const roleLabel = t(p.role === 'admin' ? 'common.role_admin' : p.role === 'seller' ? 'common.role_seller' : 'common.role_customer');
  const theme = storedTheme();

  view.innerHTML = `
    <section class="view">
      <h1 class="page-title">${t('account.title')}</h1>
      <div class="card row spread mb" style="gap:14px">
        <div class="row" style="gap:14px">
          <span class="brand-mark" style="width:52px;height:52px;border-radius:16px">${icon('user', 26)}</span>
          <div>
            <strong style="font-size:17px">${esc(p.full_name || state.user.email)}</strong>
            <div class="small muted">${esc(state.user.email)}${p.phone ? ' · ' + esc(p.phone) : ''}</div>
            <span class="tag green mt-s">${roleLabel}</span>
          </div>
        </div>
        <button class="btn btn-ghost btn-sm" id="logout">${icon('logout', 16)}${t('common.logout')}</button>
      </div>

      <div class="grid-cards" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr))">
        ${menuItem('#/orders', 'receipt', 'account.orders')}
        ${menuItem('#/favorites', 'heart', 'account.favorites')}
        ${p.role === 'seller' ? menuItem('#/seller', 'store', 'account.seller_cabinet') : ''}
        ${p.role === 'admin' ? menuItem('#/admin', 'shield', 'account.admin_panel') : ''}
      </div>

      <div class="section page-with-aside">
        <div class="card">
          <h2 class="section-title" style="margin:0 0 12px;font-size:16px">${t('account.notifications')}</h2>
          <div id="notif-list">${t('common.loading')}</div>
        </div>
        <div class="card">
          <h2 class="section-title" style="margin:0 0 12px;font-size:16px">${t('account.addresses')}</h2>
          <div id="addr-list">${t('common.loading')}</div>
          <form id="addr-form" class="form mt" style="gap:8px">
            <input class="input" name="label" maxlength="40" placeholder="${t('account.address_label')}" aria-label="${t('account.address_label')}">
            <input class="input" name="address" required minlength="5" maxlength="300" placeholder="${t('account.address_text')}" aria-label="${t('account.address_text')}">
            <button class="btn btn-sm" type="submit">${icon('plus', 16)}${t('account.add_address')}</button>
          </form>
        </div>
      </div>

      <div class="card mt">
        <h2 class="section-title" style="margin:0 0 12px;font-size:16px">${t('account.settings')}</h2>
        <div class="row spread mb">
          <span class="label">${t('account.language')}</span>
          <div class="seg">
            <button type="button" data-lang="uz" class="${getLang() === 'uz' ? 'active' : ''}">O'zbekcha</button>
            <button type="button" data-lang="ru" class="${getLang() === 'ru' ? 'active' : ''}">Русский</button>
          </div>
        </div>
        <div class="row spread">
          <span class="label">${t('account.theme')}</span>
          <div class="seg">
            <button type="button" data-theme="auto" class="${theme === 'auto' ? 'active' : ''}">${t('account.theme_auto')}</button>
            <button type="button" data-theme="light" class="${theme === 'light' ? 'active' : ''}">${t('account.theme_light')}</button>
            <button type="button" data-theme="dark" class="${theme === 'dark' ? 'active' : ''}">${t('account.theme_dark')}</button>
          </div>
        </div>
      </div>
    </section>`;

  view.querySelector('#logout').addEventListener('click', async () => {
    await signOut();
    toast(t('auth.logout_done'));
    location.hash = '#/';
  });
  view.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => setLanguage(b.dataset.lang)));
  view.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', () => {
    try { localStorage.setItem(THEME_KEY, b.dataset.theme); } catch { /* not persisted */ }
    applyTheme(b.dataset.theme);
    renderChrome();
    render();
  }));

  loadNotifications(view);
  loadAddresses(view);
  view.querySelector('#addr-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const address = f.elements.address.value.trim();
    if (address.length < 5) { toast(t('err.address_required'), 'err'); return; }
    const { error } = await sb.from('tj_addresses').insert({ user_id: state.user.id, label: f.elements.label.value.trim(), address });
    if (error) { toast(errText(error), 'err'); return; }
    toast(t('account.address_saved'));
    f.reset();
    loadAddresses(view);
  });
}

function menuItem(href, ic, labelKey) {
  return `<a class="card row" href="${href}" style="color:inherit;gap:12px;padding:16px">
    <span class="stat-ico" style="width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:var(--c-primary-100);color:var(--c-primary-600)">${icon(ic, 20)}</span>
    <strong>${t(labelKey)}</strong></a>`;
}

async function loadNotifications(view) {
  const el = view.querySelector('#notif-list');
  const { data, error } = await sb.from('tj_notifications')
    .select('id,title,body,is_read,created_at').eq('user_id', state.user.id)
    .order('created_at', { ascending: false }).limit(20);
  if (error) { el.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  if (!data.length) { el.innerHTML = `<p class="muted" style="margin:0">${t('account.no_notifications')}</p>`; return; }
  const unread = data.filter((n) => !n.is_read).length;
  el.innerHTML = `
    ${unread ? `<button class="btn btn-ghost btn-sm mb" id="mark-read">${icon('check', 16)}${t('account.mark_all_read')}</button>` : ''}
    <div class="stack" style="gap:8px">${data.map((n) => `
      <div class="line" style="padding:10px 12px;border-radius:12px;background:${n.is_read ? 'var(--c-surface-2)' : 'var(--c-primary-100)'}">
        <strong>${esc(n.title)}</strong>
        ${n.body ? `<div class="small">${esc(n.body)}</div>` : ''}
        <div class="small muted">${formatDate(n.created_at)}</div>
      </div>`).join('')}</div>`;
  el.querySelector('#mark-read')?.addEventListener('click', async () => {
    await sb.from('tj_notifications').update({ is_read: true }).eq('user_id', state.user.id).eq('is_read', false);
    refreshUnread();
    loadNotifications(view);
  });
}

async function loadAddresses(view) {
  const el = view.querySelector('#addr-list');
  const { data, error } = await sb.from('tj_addresses').select('id,label,address')
    .eq('user_id', state.user.id).order('created_at', { ascending: false });
  if (error) { el.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  if (!data.length) { el.innerHTML = `<p class="muted" style="margin:0 0 8px">${t('checkout.address_hint')}</p>`; return; }
  el.innerHTML = `<div class="stack" style="gap:8px">${data.map((a) => `
    <div class="line row spread" style="padding:10px 12px;border-radius:12px;background:var(--c-surface-2)">
      <div><strong>${esc(a.label || t('common.address'))}</strong><div class="small">${esc(a.address)}</div></div>
      <button class="icon-btn" data-del-addr="${a.id}" aria-label="${t('common.delete')}">${icon('trash', 18)}</button>
    </div>`).join('')}</div>`;
  el.querySelectorAll('[data-del-addr]').forEach((b) => b.addEventListener('click', async () => {
    const { error: delErr } = await sb.from('tj_addresses').delete().eq('id', b.dataset.delAddr);
    if (delErr) { toast(errText(delErr), 'err'); return; }
    toast(t('account.address_deleted'));
    loadAddresses(view);
  }));
}

// ---------- Boot ----------
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.hostname === 'localhost' || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline cache is optional */ });
}

async function boot() {
  applyTheme(storedTheme());
  const lang = await loadLang(detectLang()).catch(() => 'uz');
  document.documentElement.lang = lang;
  applyI18n();

  await loadSession().catch(() => {});
  if (!state.user && telegramInitData()) {
    await telegramLogin().catch(() => false);
    await loadSession().catch(() => {});
  }
  renderChrome();
  initMotion();

  // Deferred so Supabase calls never run inside its own auth callback.
  sb.auth.onAuthStateChange((event) => {
    if (event !== 'SIGNED_IN' && event !== 'SIGNED_OUT' && event !== 'TOKEN_REFRESHED') return;
    setTimeout(async () => {
      await loadSession().catch(() => {});
      refreshUnread();
      render();
    }, 0);
  });

  window.addEventListener('hashchange', () => render());
  window.addEventListener('storage', (e) => { if (e.key === 'tejam_cart') updateCartBadge(); });
  if (!location.hash) location.hash = '#/';
  refreshUnread();
  render();
  registerServiceWorker();
}

boot();
