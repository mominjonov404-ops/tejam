import { sb } from './supabase.js';
import { t } from './i18n.js';
import { state, isLoggedIn, hasRole } from './auth.js';
import { CART_KEY } from './config.js';
import { icon, esc, money, formatDate, toast, errText, skeleton, emptyState, effectivePrice, normalizePhone } from './utils.js';

// ---------- Cart (per-viewer convenience, stored in localStorage; server re-prices on checkout) ----------
const emptyCart = () => ({ storeId: null, storeName: '', items: {} });

function readCart() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY));
    return parsed && parsed.items ? parsed : emptyCart();
  } catch { return emptyCart(); }
}

function writeCart(cart) {
  try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch { /* storage unavailable: cart lives for this page only */ }
  updateCartBadge();
}

export function getCart() { return readCart(); }
export function cartStoreId() { return readCart().storeId; }
export function cartItemQty(productId) { return readCart().items[productId]?.qty || 0; }
export function cartCount() { return Object.values(readCart().items).reduce((s, i) => s + i.qty, 0); }

export function clearCart() { writeCart(emptyCart()); }

export function addToCart(product, qty = 1) {
  const cart = readCart();
  if (cart.storeId && cart.storeId !== product.store_id && Object.keys(cart.items).length) {
    if (!window.confirm(t('cart.other_store'))) return false;
    cart.items = {};
  }
  const existing = cart.items[product.id];
  const max = Number(product.quantity);
  const nextQty = Math.min(max, (existing?.qty || 0) + qty);
  cart.storeId = product.store_id;
  cart.storeName = product.store?.name || cart.storeName;
  cart.items[product.id] = {
    id: product.id,
    name: product.name,
    price: effectivePrice(product),
    unit: product.unit,
    image: product.image_url || '',
    isTejam: Boolean(product.is_tejam),
    basePrice: Number(product.price),
    max,
    qty: nextQty,
  };
  writeCart(cart);
  return true;
}

export function setCartQty(productId, qty) {
  const cart = readCart();
  if (!cart.items[productId]) return;
  if (qty <= 0) delete cart.items[productId];
  else cart.items[productId].qty = Math.min(qty, cart.items[productId].max);
  if (!Object.keys(cart.items).length) { cart.storeId = null; cart.storeName = ''; }
  writeCart(cart);
}

export function removeFromCart(productId) { setCartQty(productId, 0); }

export function updateCartBadge() {
  const el = document.getElementById('cart-badge');
  if (!el) return;
  const n = cartCount();
  el.textContent = String(n);
  el.classList.toggle('hidden', n === 0);
}

// ---------- Status helpers ----------
export const ORDER_STATUSES = ['pending', 'accepted', 'preparing', 'ready', 'delivering', 'completed'];

export function timelineFor(order) {
  const steps = ORDER_STATUSES.filter((s) => s !== 'delivering' || order.method === 'delivery');
  const idx = steps.indexOf(order.status);
  return steps.map((s, i) => `<span class="step ${idx >= 0 && i <= idx ? 'done' : ''}">${t('order.' + s)}</span>`).join('');
}

export function statusBadge(status) {
  return `<span class="status ${esc(status)}">${t('order.' + status)}</span>`;
}

// Next valid actions for the seller/admin, mirroring tj_update_order_status (server enforces the real rules).
export function sellerActions(order) {
  const s = order.status;
  const acts = [];
  if (s === 'pending') acts.push(['accepted', 'order.accept', 'btn'], ['rejected', 'order.reject', 'btn btn-danger']);
  if (s === 'accepted') acts.push(['preparing', 'order.to_preparing', 'btn']);
  if (s === 'preparing') acts.push(['ready', 'order.to_ready', 'btn']);
  if (s === 'ready') acts.push(order.method === 'delivery' ? ['delivering', 'order.to_delivering', 'btn'] : ['completed', 'order.to_completed', 'btn']);
  if (s === 'delivering') acts.push(['completed', 'order.to_completed', 'btn']);
  if (['pending', 'accepted', 'preparing', 'ready'].includes(s)) acts.push(['cancelled', 'order.seller_cancel', 'btn btn-ghost']);
  return acts;
}

export async function setOrderStatus(orderId, status) {
  const { data, error } = await sb.rpc('tj_update_order_status', { p_order_id: orderId, p_status: status });
  if (error) throw error;
  return data;
}

// ---------- Checkout ----------
export async function viewCheckout(container) {
  if (!isLoggedIn()) { location.hash = '#/auth'; toast(t('auth.login_required'), 'err'); return; }
  if (!hasRole('customer')) { toast(t('auth.wrong_role'), 'err'); location.hash = '#/cart'; return; }
  const cart = readCart();
  const lines = Object.values(cart.items);
  if (!lines.length || !cart.storeId) { location.hash = '#/cart'; return; }

  container.innerHTML = `<section class="view">${skeleton(1)}</section>`;
  const [{ data: store }, { data: addresses }] = await Promise.all([
    sb.from('tj_stores').select('id,name,phone,address,supports_pickup,supports_delivery,is_approved,is_blocked').eq('id', cart.storeId).maybeSingle(),
    sb.from('tj_addresses').select('id,label,address').eq('user_id', state.user.id).order('created_at', { ascending: false }),
  ]);

  if (!store || !store.is_approved || store.is_blocked) {
    container.innerHTML = `<section class="view"><div class="notice danger">${icon('alert', 18)}<span>${t('err.store_unavailable')}</span></div></section>`;
    return;
  }

  const methods = [store.supports_pickup && 'pickup', store.supports_delivery && 'delivery'].filter(Boolean);
  const defaultMethod = methods[0] || 'pickup';
  const subtotal = lines.reduce((s, i) => s + i.price * i.qty, 0);
  const saved = lines.reduce((s, i) => s + (i.basePrice - i.price) * i.qty, 0);

  container.innerHTML = `
    <section class="view page-with-aside">
      <div>
        <a class="link-btn" href="#/cart">${icon('back', 16)} ${t('cart.title')}</a>
        <h1 class="page-title mt-s">${t('checkout.title')}</h1>
        <form id="checkout" class="card form" novalidate>
          <fieldset class="field" style="border:0;padding:0;margin:0">
            <legend class="label" style="padding:0;margin-bottom:8px">${t('checkout.method')}</legend>
            <div class="role-picker">
              ${['pickup', 'delivery'].map((m) => `
                <label class="role-option ${m === defaultMethod ? 'selected' : ''} ${methods.includes(m) ? '' : 'hidden'}">
                  <input type="radio" name="method" value="${m}" ${m === defaultMethod ? 'checked' : ''}>
                  ${icon(m === 'pickup' ? 'bag' : 'truck', 24)}
                  <strong>${t('checkout.' + m)}</strong>
                  <span>${t('checkout.' + m + '_text')}</span>
                </label>`).join('')}
            </div>
          </fieldset>

          <div class="field">
            <label for="c-phone">${t('common.phone')}</label>
            <input class="input" id="c-phone" name="phone" type="tel" required value="${esc(state.profile?.phone || '')}" autocomplete="tel">
            <div class="field-error" data-err="phone"></div>
          </div>

          <div class="field" id="address-field">
            <label for="c-address">${t('common.address')}</label>
            ${addresses?.length ? `
              <select class="select" id="c-saved" aria-label="${t('checkout.pick_address')}">
                <option value="">${t('checkout.pick_address')}</option>
                ${addresses.map((a) => `<option value="${esc(a.address)}">${esc(a.label || a.address)}</option>`).join('')}
              </select>` : ''}
            <textarea class="textarea" id="c-address" name="address" rows="2" placeholder="${t('checkout.address_hint')}"></textarea>
            <div class="field-error" data-err="address"></div>
          </div>

          <div class="field">
            <span class="label">${t('checkout.payment')}</span>
            <div class="notice ok">${icon('check', 18)}<span>${t('checkout.cash')}</span></div>
          </div>

          <div class="field">
            <label for="c-note">${t('common.note')} <span class="muted">(${t('common.optional')})</span></label>
            <textarea class="textarea" id="c-note" name="note" rows="2" maxlength="500"></textarea>
          </div>

          <button class="btn btn-block" type="submit" id="c-submit">${icon('check', 18)}${t('checkout.submit')}</button>
        </form>
      </div>

      <aside class="card summary mt" style="position:sticky;top:80px">
        <h2 class="section-title" style="margin:0 0 6px;font-size:16px">${esc(t('cart.store', { s: store.name }))}</h2>
        ${lines.map((i) => `<div class="line"><span>${esc(i.name)} × ${i.qty}</span><span>${money(i.price * i.qty)}</span></div>`).join('')}
        <div class="line"><span class="muted">${t('cart.subtotal')}</span><span>${money(subtotal)}</span></div>
        ${saved > 0 ? `<div class="line" style="color:var(--c-primary-600)"><span>${t('cart.saved')}</span><span>−${money(saved)}</span></div>` : ''}
        <div class="line total"><span>${t('common.total')}</span><span id="c-total">${money(subtotal)}</span></div>
      </aside>
    </section>`;

  const form = container.querySelector('#checkout');
  const addressField = container.querySelector('#address-field');
  const savedSelect = container.querySelector('#c-saved');
  const addressInput = container.querySelector('#c-address');

  const applyMethod = () => {
    const method = form.elements.method.value;
    addressField.classList.toggle('hidden', method !== 'delivery');
    form.querySelectorAll('.role-option').forEach((el) => {
      el.classList.toggle('selected', el.querySelector('input').checked);
    });
  };
  form.querySelectorAll('input[name="method"]').forEach((i) => i.addEventListener('change', applyMethod));
  savedSelect?.addEventListener('change', () => { if (savedSelect.value) addressInput.value = savedSelect.value; });
  applyMethod();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const method = form.elements.method.value;
    const phone = normalizePhone(form.elements.phone.value);
    const address = addressInput.value.trim();
    const errors = {
      phone: phone ? '' : t('err.phone_required'),
      address: method === 'delivery' && address.length < 5 ? t('err.address_required') : '',
    };
    Object.entries(errors).forEach(([k, v]) => {
      const el = form.querySelector(`[data-err="${k}"]`);
      if (el) el.textContent = v;
    });
    if (errors.phone || errors.address) return;

    const submit = form.querySelector('#c-submit');
    submit.disabled = true;
    try {
      const { data: orderId, error } = await sb.rpc('tj_create_order', {
        p_store_id: store.id,
        p_method: method,
        p_contact_phone: phone,
        p_delivery_address: method === 'delivery' ? address : null,
        p_note: form.elements.note.value.trim(),
        p_items: lines.map((i) => ({ product_id: i.id, quantity: i.qty })),
      });
      if (error) throw error;
      clearCart();
      toast(t('checkout.success'));
      location.hash = `#/orders/${orderId}`;
    } catch (err) {
      toast(errText(err), 'err');
      submit.disabled = false;
    }
  });
}

// ---------- Cart page ----------
export function viewCart(container) {
  const cart = readCart();
  const lines = Object.values(cart.items);
  if (!lines.length) {
    container.innerHTML = `<section class="view"><h1 class="page-title">${t('cart.title')}</h1>
      ${emptyState('cart', t('cart.empty'), `<a class="btn btn-sm" href="#/catalog">${t('cart.empty_cta')}</a>`)}</section>`;
    return;
  }
  const subtotal = lines.reduce((s, i) => s + i.price * i.qty, 0);
  const saved = lines.reduce((s, i) => s + (i.basePrice - i.price) * i.qty, 0);

  container.innerHTML = `
    <section class="view page-with-aside">
      <div>
        <h1 class="page-title">${t('cart.title')}</h1>
        <p class="page-sub">${esc(t('cart.store', { s: cart.storeName }))}</p>
        <div class="stack">
          ${lines.map((i) => `
            <div class="card cart-line" data-line="${i.id}">
              <div class="cart-thumb">${i.image ? `<img src="${esc(i.image)}" alt="">` : icon('leaf', 26)}</div>
              <div>
                <strong>${esc(i.name)}</strong>
                ${i.isTejam ? `<div class="tags mt-s"><span class="tag amber">${icon('leaf', 13)}${t('tejam.badge')}</span></div>` : ''}
                <div class="muted small mt-s">${money(i.price)} / ${esc(i.unit)}</div>
              </div>
              <div class="cart-actions">
                <div class="qty">
                  <button type="button" data-dec="${i.id}" aria-label="-">−</button>
                  <span>${i.qty}</span>
                  <button type="button" data-inc="${i.id}" aria-label="+" ${i.qty >= i.max ? 'disabled' : ''}>+</button>
                </div>
                <button class="icon-btn" data-rm="${i.id}" aria-label="${t('cart.remove')}">${icon('trash', 18)}</button>
              </div>
            </div>`).join('')}
        </div>
        <div class="row mt spread">
          <button class="btn btn-ghost btn-sm" id="clear-cart">${icon('x', 16)}${t('cart.clear')}</button>
        </div>
      </div>
      <aside class="card summary mt" style="position:sticky;top:80px">
        <div class="line"><span class="muted">${t('cart.subtotal')}</span><span>${money(subtotal)}</span></div>
        ${saved > 0 ? `<div class="line" style="color:var(--c-primary-600)"><span>${t('cart.saved')}</span><span>−${money(saved)}</span></div>` : ''}
        <div class="line total"><span>${t('common.total')}</span><span>${money(subtotal)}</span></div>
        <a class="btn btn-block mt-s" href="#/checkout">${icon('check', 18)}${t('checkout.submit')}</a>
      </aside>
    </section>`;

  const change = (id, delta) => {
    const item = readCart().items[id];
    if (!item) return;
    setCartQty(id, item.qty + delta);
    viewCart(container);
  };
  container.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', () => change(b.dataset.inc, 1)));
  container.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', () => change(b.dataset.dec, -1)));
  container.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { removeFromCart(b.dataset.rm); viewCart(container); }));
  container.querySelector('#clear-cart')?.addEventListener('click', () => { clearCart(); viewCart(container); });
}

// ---------- Customer orders ----------
export async function viewOrders(container) {
  if (!isLoggedIn()) { location.hash = '#/auth'; toast(t('auth.login_required'), 'err'); return; }
  container.innerHTML = `<section class="view"><h1 class="page-title">${t('orders.title')}</h1><div id="orders-list">${skeleton(2)}</div></section>`;
  const list = container.querySelector('#orders-list');
  const { data, error } = await sb.from('tj_orders')
    .select('id,status,method,total,saved_amount,created_at,tj_stores(name),tj_order_items(product_name,quantity,line_total)')
    .eq('customer_id', state.user.id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) { list.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  list.innerHTML = data?.length
    ? `<div class="stack">${data.map((o) => `
        <a class="card order-card" href="#/orders/${o.id}" style="color:inherit">
          <div class="order-head">
            <strong>${esc(o.tj_stores?.name || '')}</strong>
            ${statusBadge(o.status)}
          </div>
          <div class="row small muted">
            <span>${formatDate(o.created_at)}</span><span>·</span>
            <span>${t(o.method === 'delivery' ? 'orders.method_delivery' : 'orders.method_pickup')}</span><span>·</span>
            <span>${o.tj_order_items?.length || 0} ${t('orders.items').toLowerCase()}</span>
          </div>
          <div class="row spread">
            <span class="bold">${money(o.total)}</span>
            ${Number(o.saved_amount) > 0 ? `<span class="tag green">${t('orders.saved', { s: money(o.saved_amount) })}</span>` : ''}
          </div>
        </a>`).join('')}</div>`
    : emptyState('receipt', t('orders.empty'), `<a class="btn btn-sm" href="#/catalog">${t('cart.empty_cta')}</a>`);
}

export async function viewOrderDetail(container, id) {
  if (!isLoggedIn()) { location.hash = '#/auth'; toast(t('auth.login_required'), 'err'); return; }
  container.innerHTML = `<section class="view">${skeleton(1)}</section>`;
  const { data: o, error } = await sb.from('tj_orders')
    .select('id,customer_id,status,method,total,saved_amount,delivery_address,contact_phone,note,created_at,tj_stores(id,name,phone,address),tj_order_items(product_name,quantity,unit_price,line_total)')
    .eq('id', id).maybeSingle();
  if (error || !o) {
    container.innerHTML = `<section class="view"><a class="link-btn" href="#/orders">${icon('back', 16)} ${t('orders.back_list')}</a>
      <div class="mt">${emptyState('alert', t('orders.not_found'))}</div></section>`;
    return;
  }
  const { data: review } = await sb.from('tj_reviews').select('rating,comment').eq('order_id', id).maybeSingle();
  const cancellable = ['pending', 'accepted'].includes(o.status);
  const reviewable = o.status === 'completed' && !review;

  container.innerHTML = `
    <section class="view">
      <a class="link-btn" href="#/orders">${icon('back', 16)} ${t('orders.back_list')}</a>
      <div class="stack mt" style="max-width:720px">
        <div class="card order-card">
          <div class="order-head">
            <div>
              <h1 class="section-title" style="margin:0">${esc(o.tj_stores?.name || '')}</h1>
              <div class="small muted">${formatDate(o.created_at)}</div>
            </div>
            ${statusBadge(o.status)}
          </div>
          ${['rejected', 'cancelled'].includes(o.status) ? '' : `<div class="timeline">${timelineFor(o)}</div>`}
          <dl class="kv" style="margin:0">
            <dt>${t('common.status')}</dt><dd>${t(o.method === 'delivery' ? 'orders.method_delivery' : 'orders.method_pickup')}</dd>
            <dt>${t('common.phone')}</dt><dd>${esc(o.contact_phone)}</dd>
            ${o.method === 'delivery' ? `<dt>${t('common.address')}</dt><dd>${esc(o.delivery_address || '')}</dd>` : `<dt>${t('common.address')}</dt><dd>${esc(o.tj_stores?.address || '')}</dd>`}
            ${o.note ? `<dt>${t('common.note')}</dt><dd>${esc(o.note)}</dd>` : ''}
          </dl>
        </div>

        <div class="card">
          <h2 class="section-title" style="margin:0 0 10px;font-size:16px">${t('orders.items')}</h2>
          <div class="stack" style="gap:8px">
            ${o.tj_order_items.map((i) => `<div class="line row spread"><span>${esc(i.product_name)} × ${i.quantity}</span><span>${money(i.line_total)}</span></div>`).join('')}
          </div>
          <div class="summary mt">
            ${Number(o.saved_amount) > 0 ? `<div class="line" style="color:var(--c-primary-600)"><span>${t('cart.saved')}</span><span>${money(o.saved_amount)}</span></div>` : ''}
            <div class="line total"><span>${t('common.total')}</span><span>${money(o.total)}</span></div>
          </div>
        </div>

        ${cancellable ? `<button class="btn btn-danger" id="cancel-order">${icon('x', 18)}${t('orders.cancel')}</button>` : ''}

        ${review ? `<div class="notice ok">${icon('star', 18)}<span>${t('orders.reviewed')}: ${Array.from({ length: review.rating }, () => icon('star', 13)).join('')}${review.comment ? ' — ' + esc(review.comment) : ''}</span></div>` : ''}
        ${reviewable ? `
          <form class="card form" id="review-form">
            <h2 class="section-title" style="margin:0;font-size:16px">${t('orders.review_title')}</h2>
            <div class="field">
              <label for="r-rating">${t('common.rating')}</label>
              <select class="select" id="r-rating" name="rating">
                ${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n} / 5</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="r-comment">${t('common.comment')} <span class="muted">(${t('common.optional')})</span></label>
              <textarea class="textarea" id="r-comment" name="comment" maxlength="500"></textarea>
            </div>
            <button class="btn" type="submit">${icon('star', 18)}${t('common.submit')}</button>
          </form>` : ''}
        <details class="card">
          <summary style="cursor:pointer;font-weight:600">${icon('alert', 16)} ${t('report.button')}</summary>
          <form class="form" id="report-form" style="margin-top:12px">
            <div class="field">
              <label for="rp-reason">${t('report.reason')}</label>
              <textarea class="textarea" id="rp-reason" name="reason" minlength="5" maxlength="500" required></textarea>
            </div>
            <button class="btn btn-danger" type="submit">${icon('alert', 16)}${t('report.button')}</button>
          </form>
        </details>
      </div>
    </section>`;

  container.querySelector('#cancel-order')?.addEventListener('click', async () => {
    if (!window.confirm(t('orders.cancel_confirm'))) return;
    try {
      await setOrderStatus(id, 'cancelled');
      toast(t('order.advance_done'));
      viewOrderDetail(container, id);
    } catch (err) { toast(errText(err), 'err'); }
  });

  container.querySelector('#report-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const reason = form.elements.reason.value.trim();
    if (reason.length < 5) return;
    btn.disabled = true;
    try {
      const { error: insErr } = await sb.from('tj_reports').insert({
        reporter_id: state.user.id,
        target_type: 'order',
        target_id: id,
        reason,
      });
      if (insErr) throw insErr;
      toast(t('report.sent'));
      form.reset();
    } catch (err) {
      toast(errText(err), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  container.querySelector('#review-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      const { error: insErr } = await sb.from('tj_reviews').insert({
        order_id: id,
        customer_id: state.user.id,
        store_id: o.tj_stores.id,
        rating: Number(form.elements.rating.value),
        comment: form.elements.comment.value.trim(),
      });
      if (insErr) throw insErr;
      toast(t('orders.review_done'));
      viewOrderDetail(container, id);
    } catch (err) {
      toast(errText(err), 'err');
      btn.disabled = false;
    }
  });
}
