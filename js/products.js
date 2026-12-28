import { sb } from './supabase.js';
import { t, getLang } from './i18n.js';
import { state, isLoggedIn } from './auth.js';
import { icon, esc, money, numberFmt, discountPercent, effectivePrice, daysUntil, todayIso, toast, errText, skeleton, emptyState } from './utils.js';
import { addToCart, cartItemQty } from './orders.js';

const PRODUCT_SELECT = [
  'id', 'name', 'description', 'price', 'discount_price', 'quantity', 'unit',
  'expires_at', 'storage_condition', 'is_tejam', 'image_url', 'category_id', 'store_id',
  'tj_stores!inner(id,name,region,address,phone,working_hours,supports_pickup,supports_delivery,rating_avg,rating_count,latitude,longitude,is_approved,is_blocked,store_type)',
].join(',');

let categoriesCache = null;

export async function getCategories() {
  if (categoriesCache) return categoriesCache;
  const { data, error } = await sb.from('tj_categories').select('id,slug,name_uz,name_ru,sort_order').order('sort_order');
  if (error) throw error;
  categoriesCache = data || [];
  return categoriesCache;
}

const catName = (c) => (getLang() === 'ru' ? c.name_ru : c.name_uz);

function baseQuery() {
  return sb.from('tj_products')
    .select(PRODUCT_SELECT)
    .eq('is_active', true)
    .gt('quantity', 0)
    .eq('tj_stores.is_approved', true)
    .eq('tj_stores.is_blocked', false)
    .or(`expires_at.is.null,expires_at.gte.${todayIso()}`);
}

export async function fetchProducts({ categoryId, tejamOnly, region, q, limit = 200 } = {}) {
  let query = baseQuery().order('created_at', { ascending: false }).limit(limit);
  if (categoryId) query = query.eq('category_id', categoryId);
  if (tejamOnly) query = query.eq('is_tejam', true);
  if (region) query = query.eq('tj_stores.region', region);
  if (q) query = query.ilike('name', `%${q.replace(/[%_]/g, '')}%`);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map(normalize);
}

function normalize(p) {
  return { ...p, store: p.tj_stores };
}

async function fetchFavoriteIds() {
  if (!isLoggedIn()) return new Set();
  const { data } = await sb.from('tj_favorites').select('product_id').eq('user_id', state.user.id);
  return new Set((data || []).map((r) => r.product_id));
}

export function productCard(p, { fav = false, index = 0 } = {}) {
  const price = Number(p.price);
  const discount = p.discount_price != null ? Number(p.discount_price) : null;
  const pct = discount ? discountPercent(price, discount) : 0;
  const days = daysUntil(p.expires_at);
  const expiryTag = days == null ? '' : `<span class="tag ${days <= 2 ? 'amber' : ''}">${icon('clock', 13)}${esc(t('product.expires_in', { d: p.expires_at }))}</span>`;
  const methods = [
    p.store.supports_pickup ? `<span class="tag">${icon('bag', 13)}${t('orders.method_pickup')}</span>` : '',
    p.store.supports_delivery ? `<span class="tag">${icon('truck', 13)}${t('orders.method_delivery')}</span>` : '',
  ].join('');
  const inCart = cartItemQty(p.id);
  return `
    <article class="product" style="animation-delay:${Math.min(index, 8) * 40}ms" data-product="${p.id}">
      <div class="product-media">
        ${p.is_tejam ? `<span class="badge-tejam">${icon('leaf', 14)}${t('tejam.badge')}</span>` : ''}
        ${pct ? `<span class="discount-badge">-${pct}%</span>` : ''}
        ${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : `<div class="product-placeholder">${icon('leaf', 44)}</div>`}
        <button class="fav-btn ${fav ? 'on' : ''}" data-fav="${p.id}" aria-pressed="${fav}" aria-label="${t('favorites.title')}">${icon('heart', 18)}</button>
      </div>
      <div class="product-body">
        <h3 class="product-name"><a href="#/product/${p.id}">${esc(p.name)}</a></h3>
        <div class="product-store">${icon('store', 13)}<span>${esc(p.store.name)}</span></div>
        <div class="price-row">
          <span class="price">${money(discount ?? price)}</span>
          ${discount ? `<span class="price-old">${money(price)}</span>` : ''}
        </div>
        <div class="tags">
          <span class="tag">${icon('box', 13)}${numberFmt(p.quantity)} ${esc(p.unit)} ${t('common.left')}</span>
          ${expiryTag}
          ${methods}
        </div>
      </div>
      <div class="product-foot">
        <button class="btn btn-sm btn-block" data-add="${p.id}">
          ${icon('cart', 16)}${inCart ? t('product.in_cart', { n: inCart }) : t('product.add_to_cart')}
        </button>
      </div>
    </article>`;
}

function bindProductGrid(root, products, favIds) {
  root.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = products.find((x) => x.id === btn.dataset.add);
      if (!p) return;
      const ok = addToCart(p, 1);
      if (ok) {
        toast(t('product.added'));
        btn.innerHTML = `${icon('cart', 16)}${t('product.in_cart', { n: cartItemQty(p.id) })}`;
      }
    });
  });
  root.querySelectorAll('[data-fav]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!isLoggedIn()) { location.hash = '#/auth'; toast(t('auth.login_required'), 'err'); return; }
      const id = btn.dataset.fav;
      const on = btn.classList.contains('on');
      btn.disabled = true;
      try {
        if (on) {
          const { error } = await sb.from('tj_favorites').delete().eq('user_id', state.user.id).eq('product_id', id);
          if (error) throw error;
          favIds.delete(id);
        } else {
          const { error } = await sb.from('tj_favorites').insert({ user_id: state.user.id, product_id: id });
          if (error) throw error;
          favIds.add(id);
        }
        btn.classList.toggle('on', !on);
        btn.setAttribute('aria-pressed', String(!on));
        toast(t(on ? 'product.fav_removed' : 'product.fav_added'));
      } catch (err) {
        toast(errText(err), 'err');
      } finally {
        btn.disabled = false;
      }
    });
  });
}

// ---------- Home ----------
export async function viewHome(container) {
  container.innerHTML = `
    <section class="view">
      <div class="hero">
        <h1>${t('home.hero_title')}</h1>
        <p>${t('home.hero_text')}</p>
        <div class="row">
          <a class="btn btn-accent" href="#/catalog">${icon('search', 18)}${t('home.cta_shop')}</a>
          <a class="btn btn-ghost" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.35)" href="#/tejam">${icon('leaf', 18)}${t('home.cta_tejam')}</a>
        </div>
        <div class="stats-inline" id="home-stats"></div>
      </div>

      <div class="section">
        <div class="section-head"><h2 class="section-title">${t('home.tejam_title')}</h2><a class="link-btn" href="#/tejam">${t('nav.tejam')} →</a></div>
        <div id="home-tejam">${skeleton(4)}</div>
      </div>

      <div class="section">
        <div class="section-head"><h2 class="section-title">${t('catalog.title')}</h2></div>
        <div class="chips" id="home-cats"></div>
      </div>

      <div class="section">
        <h2 class="section-title">${t('home.how_title')}</h2>
        <div class="steps mt">
          ${[1, 2, 3].map((n) => `
            <div class="card step-card">
              <span class="step-num">${n}</span>
              <strong>${t(`home.how_${n}_title`)}</strong>
              <span class="muted small">${t(`home.how_${n}_text`)}</span>
            </div>`).join('')}
        </div>
      </div>

      <div class="section card row spread" style="gap:16px">
        <div>
          <h3 style="margin:0 0 4px" class="section-title">${t('home.seller_title')}</h3>
          <p class="muted" style="margin:0">${t('home.seller_text')}</p>
        </div>
        <a class="btn btn-accent" href="#/auth?tab=register&role=seller">${icon('store', 18)}${t('home.seller_cta')}</a>
      </div>
    </section>`;

  const statsEl = container.querySelector('#home-stats');
  sb.rpc('tj_public_stats').then(({ data }) => {
    if (!data) return;
    const items = [
      [icon('check', 14), t('home.stat_orders'), numberFmt(data.completed_orders)],
      [icon('tag', 14), t('home.stat_saved'), money(data.saved_amount)],
      [icon('leaf', 14), t('home.stat_units'), numberFmt(data.tejam_units)],
      [icon('store', 14), t('home.stat_stores'), numberFmt(data.stores)],
    ];
    statsEl.innerHTML = items.map(([i, l, v]) => `<span class="stat-pill">${i}${esc(v)} · ${esc(l)}</span>`).join('');
  }).catch(() => { statsEl.innerHTML = ''; });

  try {
    const [products, cats] = await Promise.all([fetchProducts({ tejamOnly: true, limit: 4 }), getCategories()]);
    const favIds = await fetchFavoriteIds();
    const tejamEl = container.querySelector('#home-tejam');
    tejamEl.innerHTML = products.length
      ? `<div class="grid-cards">${products.map((p, i) => productCard(p, { fav: favIds.has(p.id), index: i })).join('')}</div>`
      : emptyState('leaf', t('common.none'));
    bindProductGrid(tejamEl, products, favIds);
    container.querySelector('#home-cats').innerHTML = cats.map((c) =>
      `<a class="chip" href="#/catalog?cat=${esc(c.slug)}">${esc(catName(c))}</a>`).join('');
  } catch (err) {
    container.querySelector('#home-tejam').innerHTML = `<div class="notice danger">${esc(errText(err))}</div>`;
  }
}

// ---------- Catalog ----------
export async function viewCatalog(container, params) {
  const filters = {
    cat: params.get('cat') || '',
    q: params.get('q') || '',
    sort: params.get('sort') || 'new',
    tejam: params.get('tejam') === '1',
    method: params.get('method') || '',
    region: params.get('region') || '',
  };

  container.innerHTML = `
    <section class="view">
      <h1 class="page-title">${t('catalog.title')}</h1>
      <form class="card form mb" id="cat-filters" role="search" style="gap:10px">
        <div class="row" style="flex-wrap:nowrap">
          <input class="input" type="search" name="q" value="${esc(filters.q)}" placeholder="${t('common.search_placeholder')}" aria-label="${t('common.search_placeholder')}">
          <button class="btn" type="submit" aria-label="${t('common.search_placeholder')}">${icon('search', 18)}</button>
        </div>
        <div class="grid-2">
          <select class="select" name="sort" aria-label="${t('catalog.sort')}">
            <option value="new">${t('catalog.sort_new')}</option>
            <option value="price_asc">${t('catalog.sort_price_asc')}</option>
            <option value="price_desc">${t('catalog.sort_price_desc')}</option>
            <option value="discount">${t('catalog.sort_discount')}</option>
          </select>
          <select class="select" name="method" aria-label="${t('catalog.method')}">
            <option value="">${t('catalog.method_any')}</option>
            <option value="pickup">${t('orders.method_pickup')}</option>
            <option value="delivery">${t('orders.method_delivery')}</option>
          </select>
          <select class="select" name="region" aria-label="${t('catalog.region')}"><option value="">${t('catalog.region_any')}</option></select>
          <label class="switch"><input type="checkbox" name="tejam" ${filters.tejam ? 'checked' : ''}> ${t('catalog.only_tejam')}</label>
        </div>
      </form>
      <div class="chips" id="cat-chips"></div>
      <p class="muted small" id="cat-count" style="margin:10px 0"></p>
      <div id="cat-grid">${skeleton(6)}</div>
    </section>`;

  const form = container.querySelector('#cat-filters');
  form.elements.sort.value = filters.sort;
  form.elements.method.value = filters.method;

  let cats = [];
  try {
    cats = await getCategories();
  } catch (err) {
    container.querySelector('#cat-grid').innerHTML = `<div class="notice danger">${esc(errText(err))}</div>`;
    return;
  }
  const catSelected = cats.find((c) => c.slug === filters.cat);
  container.querySelector('#cat-chips').innerHTML = [
    `<a class="chip ${!catSelected ? 'active' : ''}" href="#/catalog${buildQuery({ ...filters, cat: '' })}">${t('common.all')}</a>`,
    ...cats.map((c) => `<a class="chip ${catSelected?.slug === c.slug ? 'active' : ''}" href="#/catalog${buildQuery({ ...filters, cat: c.slug })}">${esc(catName(c))}</a>`),
  ].join('');

  const regionSelect = form.elements.region;
  sb.from('tj_stores').select('region').eq('is_approved', true).eq('is_blocked', false).then(({ data }) => {
    const regions = [...new Set((data || []).map((r) => r.region))].sort();
    regions.forEach((r) => regionSelect.insertAdjacentHTML('beforeend', `<option value="${esc(r)}">${esc(r)}</option>`));
    regionSelect.value = filters.region;
  });

  let products = [];
  try {
    products = await fetchProducts({
      categoryId: catSelected?.id,
      tejamOnly: filters.tejam,
      region: filters.region,
      q: filters.q.trim(),
    });
  } catch (err) {
    container.querySelector('#cat-grid').innerHTML = `<div class="notice danger">${esc(errText(err))}</div>`;
    return;
  }

  if (filters.method === 'pickup') products = products.filter((p) => p.store.supports_pickup);
  if (filters.method === 'delivery') products = products.filter((p) => p.store.supports_delivery);
  products = sortProducts(products, filters.sort);

  const favIds = await fetchFavoriteIds();
  const grid = container.querySelector('#cat-grid');
  container.querySelector('#cat-count').textContent = t('catalog.count', { n: products.length });
  grid.innerHTML = products.length
    ? `<div class="grid-cards">${products.map((p, i) => productCard(p, { fav: favIds.has(p.id), index: i })).join('')}</div>`
    : emptyState('search', t('common.none'));
  bindProductGrid(grid, products, favIds);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    location.hash = '#/catalog' + buildQuery({
      cat: filters.cat,
      q: String(fd.get('q') || '').trim(),
      sort: fd.get('sort'),
      method: fd.get('method'),
      region: fd.get('region'),
      tejam: fd.get('tejam') ? '1' : '',
    });
  });
  form.elements.sort.addEventListener('change', () => form.requestSubmit());
  form.elements.method.addEventListener('change', () => form.requestSubmit());
  form.elements.region.addEventListener('change', () => form.requestSubmit());
  form.elements.tejam.addEventListener('change', () => form.requestSubmit());
}

function buildQuery(obj) {
  const qs = new URLSearchParams();
  Object.entries(obj).forEach(([k, v]) => { if (v) qs.set(k, v === true ? '1' : String(v)); });
  const s = qs.toString();
  return s ? `?${s}` : '';
}

function sortProducts(list, sort) {
  const eff = (p) => effectivePrice(p);
  const copy = [...list];
  if (sort === 'price_asc') copy.sort((a, b) => eff(a) - eff(b));
  if (sort === 'price_desc') copy.sort((a, b) => eff(b) - eff(a));
  if (sort === 'discount') copy.sort((a, b) => discountPercent(Number(b.price), b.discount_price) - discountPercent(Number(a.price), a.discount_price));
  return copy;
}

// ---------- TEJAM section ----------
export async function viewTejam(container) {
  container.innerHTML = `
    <section class="view">
      <div class="hero" style="background:linear-gradient(135deg,#f59e0b 0%,#d97706 55%,#92400e 100%)">
        <h1>${t('tejam.title')}</h1>
        <p>${t('tejam.text')}</p>
        <div class="stats-inline" id="tejam-stats"></div>
      </div>
      <div class="section" id="tejam-grid">${skeleton(6)}</div>
    </section>`;

  sb.rpc('tj_public_stats').then(({ data }) => {
    if (!data) return;
    container.querySelector('#tejam-stats').innerHTML =
      `<span class="stat-pill">${icon('leaf', 14)}${numberFmt(data.tejam_units)} ${t('tejam.badge')}</span>
       <span class="stat-pill">${icon('tag', 14)}${t('tejam.saved_label')}: ${money(data.saved_amount)}</span>`;
  }).catch(() => {});

  const grid = container.querySelector('#tejam-grid');
  try {
    const products = await fetchProducts({ tejamOnly: true });
    const favIds = await fetchFavoriteIds();
    grid.innerHTML = products.length
      ? `<div class="grid-cards">${products.map((p, i) => productCard(p, { fav: favIds.has(p.id), index: i })).join('')}</div>`
      : emptyState('leaf', t('common.none'));
    bindProductGrid(grid, products, favIds);
  } catch (err) {
    grid.innerHTML = `<div class="notice danger">${esc(errText(err))}</div>`;
  }
}

// ---------- Product detail ----------
export async function viewProduct(container, id) {
  container.innerHTML = `<section class="view">${skeleton(1)}</section>`;
  const { data, error } = await sb.from('tj_products').select(PRODUCT_SELECT).eq('id', id).maybeSingle();
  if (error || !data || !data.tj_stores) {
    container.innerHTML = `<section class="view">
      <a class="link-btn" href="#/catalog">${icon('back', 16)} ${t('common.back')}</a>
      <div class="mt">${emptyState('alert', t('product.not_found'))}</div></section>`;
    return;
  }
  const p = normalize(data);
  const available = p.quantity > 0 && p.is_active && (!p.expires_at || daysUntil(p.expires_at) >= 0);
  const price = Number(p.price);
  const discount = p.discount_price != null ? Number(p.discount_price) : null;
  const pct = discount ? discountPercent(price, discount) : 0;
  const days = daysUntil(p.expires_at);
  const store = p.store;
  const mapUrl = store.latitude && store.longitude
    ? `https://www.openstreetmap.org/?mlat=${store.latitude}&mlon=${store.longitude}#map=16/${store.latitude}/${store.longitude}`
    : '';
  const fav = (await fetchFavoriteIds()).has(p.id);
  const inCart = cartItemQty(p.id);

  container.innerHTML = `
    <section class="view">
      <a class="link-btn" href="javascript:history.back()">${icon('back', 16)} ${t('common.back')}</a>
      <div class="detail mt">
        <div>
          <div class="detail-media">
            ${p.is_tejam ? `<span class="badge-tejam" style="top:14px;left:14px">${icon('leaf', 14)}${t('tejam.badge')}</span>` : ''}
            ${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}">` : `<div class="product-placeholder">${icon('leaf', 64)}</div>`}
          </div>
        </div>
        <div class="detail-info">
          <h1 class="page-title" style="margin:0">${esc(p.name)}</h1>
          <div class="product-store">${icon('store', 14)}<span>${esc(store.name)}</span>
            ${store.rating_count ? `<span class="tag amber">${icon('star', 13)}${Number(store.rating_avg).toFixed(1)} (${store.rating_count})</span>` : ''}
          </div>
          <div class="price-row">
            <span class="price" style="font-size:26px">${money(discount ?? price)}</span>
            ${discount ? `<span class="price-old" style="font-size:15px">${money(price)}</span><span class="discount-badge" style="position:static">-${pct}%</span>` : ''}
          </div>
          <div class="tags">
            <span class="tag ${available ? 'green' : 'red'}">${icon('box', 13)}${available ? `${numberFmt(p.quantity)} ${esc(p.unit)} ${t('common.left')}` : t('product.no_stock')}</span>
            ${days == null ? '' : `<span class="tag ${days < 0 ? 'red' : days <= 2 ? 'amber' : ''}">${icon('clock', 13)}${days < 0 ? t('product.expired') : esc(t('product.expires_in', { d: p.expires_at }))}</span>`}
            <span class="tag ${store.supports_pickup ? 'green' : ''}">${icon('bag', 13)}${store.supports_pickup ? t('product.pickup_yes') : t('product.pickup_no')}</span>
            <span class="tag ${store.supports_delivery ? 'green' : ''}">${icon('truck', 13)}${store.supports_delivery ? t('product.delivery_yes') : t('product.delivery_no')}</span>
          </div>
          ${p.description ? `<p style="margin:0">${esc(p.description)}</p>` : ''}
          ${p.storage_condition ? `<div class="notice ok">${icon('shield', 18)}<span>${t('common.storage')}: ${esc(p.storage_condition)}</span></div>` : ''}

          ${available ? `
          <div class="row">
            <div class="qty" role="group" aria-label="${t('common.quantity')}">
              <button type="button" data-q="-1" aria-label="-">−</button>
              <span id="qty-val" aria-live="polite">1</span>
              <button type="button" data-q="1" aria-label="+">+</button>
            </div>
            <button class="btn" id="add-btn" style="flex:1">${icon('cart', 18)}${inCart ? t('product.in_cart', { n: inCart }) : t('product.add_to_cart')}</button>
            <button class="icon-btn" id="fav-toggle" style="border:1px solid var(--c-border);${fav ? 'color:#e11d48' : ''}" aria-pressed="${fav}" aria-label="${t('favorites.title')}">${icon('heart', 20)}</button>
          </div>` : `<div class="notice danger">${icon('alert', 18)}<span>${t('product.no_stock')}</span></div>`}

          <div class="card">
            <h3 class="section-title" style="margin:0 0 10px;font-size:16px">${t('product.store_info')}</h3>
            <dl class="kv" style="margin:0">
              <dt>${t('common.region')}</dt><dd>${esc(store.region)}</dd>
              <dt>${t('common.address')}</dt><dd>${esc(store.address)}</dd>
              <dt>${t('common.phone')}</dt><dd><a href="tel:${esc(store.phone)}">${esc(store.phone)}</a></dd>
              <dt>${t('common.hours')}</dt><dd>${esc(store.working_hours || '—')}</dd>
            </dl>
            ${mapUrl ? `<a class="btn btn-ghost btn-sm mt-s" href="${mapUrl}" target="_blank" rel="noopener">${icon('pin', 16)}${t('common.open_map')}</a>` : ''}
          </div>
        </div>
      </div>
    </section>`;

  let qty = 1;
  const qtyEl = container.querySelector('#qty-val');
  const max = Math.max(1, p.quantity - cartItemQty(p.id));
  container.querySelectorAll('[data-q]').forEach((btn) => btn.addEventListener('click', () => {
    qty = Math.min(max, Math.max(1, qty + Number(btn.dataset.q)));
    qtyEl.textContent = String(qty);
  }));
  container.querySelector('#add-btn')?.addEventListener('click', (e) => {
    if (addToCart(p, qty)) {
      toast(t('product.added'));
      e.currentTarget.innerHTML = `${icon('cart', 18)}${t('product.in_cart', { n: cartItemQty(p.id) })}`;
    }
  });
  container.querySelector('#fav-toggle')?.addEventListener('click', async (e) => {
    if (!isLoggedIn()) { location.hash = '#/auth'; toast(t('auth.login_required'), 'err'); return; }
    const btn = e.currentTarget;
    const on = btn.getAttribute('aria-pressed') === 'true';
    try {
      const q = on
        ? sb.from('tj_favorites').delete().eq('user_id', state.user.id).eq('product_id', p.id)
        : sb.from('tj_favorites').insert({ user_id: state.user.id, product_id: p.id });
      const { error } = await q;
      if (error) throw error;
      btn.setAttribute('aria-pressed', String(!on));
      btn.style.color = on ? '' : '#e11d48';
      toast(t(on ? 'product.fav_removed' : 'product.fav_added'));
    } catch (err) { toast(errText(err), 'err'); }
  });
}

// ---------- Favorites ----------
export async function viewFavorites(container) {
  container.innerHTML = `<section class="view"><h1 class="page-title">${t('favorites.title')}</h1><div id="fav-grid">${skeleton(4)}</div></section>`;
  const grid = container.querySelector('#fav-grid');
  const { data, error } = await sb.from('tj_favorites')
    .select(`created_at, tj_products!inner(${PRODUCT_SELECT})`)
    .eq('user_id', state.user.id)
    .order('created_at', { ascending: false });
  if (error) { grid.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  const products = (data || []).map((r) => normalize(r.tj_products)).filter((p) => p.is_active && p.quantity > 0);
  const favIds = new Set(products.map((p) => p.id));
  grid.innerHTML = products.length
    ? `<div class="grid-cards">${products.map((p, i) => productCard(p, { fav: true, index: i })).join('')}</div>`
    : emptyState('heart', t('favorites.empty'), `<a class="btn btn-sm" href="#/catalog">${t('cart.empty_cta')}</a>`);
  bindProductGrid(grid, products, favIds);
}
