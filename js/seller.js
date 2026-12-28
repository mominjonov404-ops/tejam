import { sb } from './supabase.js';
import { t, getLang } from './i18n.js';
import { state, isLoggedIn, hasRole } from './auth.js';
import { icon, esc, money, numberFmt, formatDate, toast, errText, skeleton, emptyState, openModal, uploadImage, todayIso, daysUntil } from './utils.js';
import { statusBadge, sellerActions, setOrderStatus } from './orders.js';
import { getCategories } from './products.js';

const catName = (c) => (getLang() === 'ru' ? c.name_ru : c.name_uz);
const STORE_TYPES = ['shop', 'supermarket', 'bakery', 'cafe', 'farm', 'produce', 'other'];

export async function viewSeller(container) {
  if (!isLoggedIn()) { location.hash = '#/auth?tab=login&role=seller'; toast(t('auth.login_required'), 'err'); return; }
  if (!hasRole('seller')) { toast(t('auth.wrong_role'), 'err'); location.hash = '#/account'; return; }
  container.innerHTML = `<section class="view">${skeleton(1)}</section>`;

  const { data: store, error } = await sb.from('tj_stores').select('*').eq('owner_id', state.user.id).maybeSingle();
  if (error) { container.innerHTML = `<section class="view"><div class="notice danger">${esc(errText(error))}</div></section>`; return; }
  if (!store) { renderCreateStore(container); return; }
  renderDashboard(container, store, 'products');
}

// ---------- Create store ----------
function renderCreateStore(container) {
  container.innerHTML = `
    <section class="view" style="max-width:720px">
      <h1 class="page-title">${t('seller.create_store')}</h1>
      <p class="page-sub">${t('seller.create_store_text')}</p>
      ${storeForm(null)}
    </section>`;
  bindStoreForm(container, null, async (values) => {
    const { error } = await sb.from('tj_stores').insert({ ...values, owner_id: state.user.id });
    if (error) throw error;
    toast(t('seller.store_created'));
    viewSeller(container);
  });
}

function storeForm(store) {
  const v = store || { store_type: 'shop', supports_pickup: true, supports_delivery: false, region: "Bo'z" };
  return `
    <form class="card form" id="store-form" novalidate>
      <div class="grid-2">
        <div class="field">
          <label for="s-name">${t('seller.store_name')}</label>
          <input class="input" id="s-name" name="name" required minlength="2" maxlength="120" value="${esc(v.name || '')}">
          <div class="field-error" data-err="name"></div>
        </div>
        <div class="field">
          <label for="s-type">${t('seller.store_type')}</label>
          <select class="select" id="s-type" name="store_type">
            ${STORE_TYPES.map((x) => `<option value="${x}" ${v.store_type === x ? 'selected' : ''}>${x}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label for="s-desc">${t('common.description')}</label>
        <textarea class="textarea" id="s-desc" name="description" maxlength="600">${esc(v.description || '')}</textarea>
      </div>
      <div class="grid-2">
        <div class="field">
          <label for="s-phone">${t('common.phone')}</label>
          <input class="input" id="s-phone" name="phone" type="tel" required value="${esc(v.phone || state.profile?.phone || '')}">
          <div class="field-error" data-err="phone"></div>
        </div>
        <div class="field">
          <label for="s-region">${t('common.region')}</label>
          <input class="input" id="s-region" name="region" required value="${esc(v.region || '')}">
        </div>
      </div>
      <div class="field">
        <label for="s-address">${t('common.address')}</label>
        <input class="input" id="s-address" name="address" required minlength="5" value="${esc(v.address || '')}">
        <div class="field-error" data-err="address"></div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label for="s-lat">${t('seller.latitude')}</label>
          <input class="input" id="s-lat" name="latitude" inputmode="decimal" placeholder="40.8" value="${v.latitude ?? ''}">
        </div>
        <div class="field">
          <label for="s-lng">${t('seller.longitude')}</label>
          <input class="input" id="s-lng" name="longitude" inputmode="decimal" placeholder="72.2" value="${v.longitude ?? ''}">
        </div>
      </div>
      <div class="field">
        <label for="s-hours">${t('common.hours')}</label>
        <input class="input" id="s-hours" name="working_hours" placeholder="09:00 - 21:00" value="${esc(v.working_hours || '')}">
      </div>
      <div class="row">
        <label class="switch"><input type="checkbox" name="supports_pickup" ${v.supports_pickup ? 'checked' : ''}> ${t('seller.supports_pickup')}</label>
        <label class="switch"><input type="checkbox" name="supports_delivery" ${v.supports_delivery ? 'checked' : ''}> ${t('seller.supports_delivery')}</label>
      </div>
      <div class="notice" id="store-msg" hidden></div>
      <button class="btn btn-block" type="submit">${icon('check', 18)}${store ? t('common.save') : t('seller.create_store')}</button>
    </form>`;
}

function bindStoreForm(root, store, onSubmit) {
  const form = root.querySelector('#store-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const lat = String(fd.get('latitude') || '').trim();
    const lng = String(fd.get('longitude') || '').trim();
    const values = {
      name: String(fd.get('name') || '').trim(),
      store_type: fd.get('store_type'),
      description: String(fd.get('description') || '').trim(),
      phone: String(fd.get('phone') || '').trim(),
      region: String(fd.get('region') || '').trim(),
      address: String(fd.get('address') || '').trim(),
      latitude: lat ? Number(lat) : null,
      longitude: lng ? Number(lng) : null,
      working_hours: String(fd.get('working_hours') || '').trim(),
      supports_pickup: fd.get('supports_pickup') === 'on',
      supports_delivery: fd.get('supports_delivery') === 'on',
    };
    const errs = {
      name: values.name.length < 2 ? t('common.required') : '',
      phone: values.phone.replace(/\D/g, '').length < 9 ? t('err.phone_required') : '',
      address: values.address.length < 5 ? t('common.required') : '',
    };
    form.querySelectorAll('[data-err]').forEach((el) => { el.textContent = errs[el.dataset.err] || ''; });
    if (Object.values(errs).some(Boolean)) return;
    if (!values.supports_pickup && !values.supports_delivery) { toast(t('checkout.no_store_method'), 'err'); return; }
    if ((lat && Number.isNaN(values.latitude)) || (lng && Number.isNaN(values.longitude))) { toast(t('common.error'), 'err'); return; }

    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await onSubmit(values, store);
    } catch (err) {
      toast(errText(err), 'err');
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- Dashboard ----------
function renderDashboard(container, store, tab) {
  const banner = !store.is_approved && !store.is_blocked
    ? `<div class="notice">${icon('clock', 18)}<span>${t('seller.pending')}</span></div>`
    : store.is_blocked ? `<div class="notice danger">${icon('alert', 18)}<span>${t('seller.blocked')}</span></div>` : '';

  container.innerHTML = `
    <section class="view">
      <div class="row spread mb">
        <div>
          <h1 class="page-title" style="margin:0">${esc(store.name)}</h1>
          <p class="page-sub" style="margin:0">${t('seller.title')}</p>
        </div>
        <span class="tag ${store.is_approved ? 'green' : ''}">${store.is_approved ? icon('check', 13) : icon('clock', 13)} ${store.is_approved ? t('admin.stat_stores') : t('admin.stat_pending')}</span>
      </div>
      ${banner}
      <div class="seg mt" role="tablist" style="flex-wrap:wrap">
        ${[['products', 'seller.tab_products'], ['orders', 'seller.tab_orders'], ['stats', 'seller.tab_stats'], ['store', 'seller.tab_store']]
          .map(([k, label]) => `<button type="button" role="tab" data-tab="${k}" class="${tab === k ? 'active' : ''}">${t(label)}</button>`).join('')}
      </div>
      <div class="mt" id="seller-body">${skeleton(2)}</div>
    </section>`;

  container.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => renderDashboard(container, store, b.dataset.tab)));
  const body = container.querySelector('#seller-body');
  if (tab === 'products') loadProducts(body, store);
  if (tab === 'orders') loadOrders(body, store);
  if (tab === 'stats') loadStats(body, store);
  if (tab === 'store') loadStoreTab(body, store, container);
}

// ---------- Products ----------
async function loadProducts(body, store) {
  const [{ data, error }, cats] = await Promise.all([
    sb.from('tj_products').select('*').eq('store_id', store.id).order('created_at', { ascending: false }),
    getCategories(),
  ]);
  if (error) { body.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  const catById = Object.fromEntries(cats.map((c) => [c.id, c]));

  body.innerHTML = `
    <div class="row spread mb">
      <span class="muted small">${data.length} ${t('common.pieces')}</span>
      <button class="btn btn-sm" id="add-product">${icon('plus', 16)}${t('seller.add_product')}</button>
    </div>
    ${data.length ? `
    <div class="table-wrap"><table>
      <thead><tr>
        <th>${t('common.name')}</th><th>${t('common.price')}</th><th>${t('common.quantity')}</th>
        <th>${t('common.expires')}</th><th>${t('common.status')}</th><th></th>
      </tr></thead>
      <tbody>
        ${data.map((p) => {
          const days = daysUntil(p.expires_at);
          return `<tr>
            <td><strong>${esc(p.name)}</strong><div class="small muted">${p.category_id && catById[p.category_id] ? esc(catName(catById[p.category_id])) : ''}${p.is_tejam ? ' · TEJAM' : ''}</div></td>
            <td>${money(p.discount_price ?? p.price)}${p.discount_price != null ? `<div class="small muted" style="text-decoration:line-through">${money(p.price)}</div>` : ''}</td>
            <td>${numberFmt(p.quantity)} ${esc(p.unit)}</td>
            <td>${p.expires_at ? `${esc(p.expires_at)}${days != null && days < 0 ? ` <span class="tag red">${t('product.expired')}</span>` : ''}` : '—'}</td>
            <td>${p.is_active ? `<span class="tag green">${icon('check', 13)}${t('seller.is_active')}</span>` : `<span class="tag">${t('seller.is_inactive')}</span>`}</td>
            <td><div class="row" style="flex-wrap:nowrap">
              <button class="icon-btn" data-edit="${p.id}" aria-label="${t('common.edit')}">${icon('edit', 18)}</button>
              <button class="icon-btn" data-del="${p.id}" aria-label="${t('common.delete')}">${icon('trash', 18)}</button>
            </div></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table></div>` : emptyState('box', t('seller.no_products'))}`;

  const products = Object.fromEntries(data.map((p) => [p.id, p]));
  body.querySelector('#add-product').addEventListener('click', () => openProductForm(null, cats, store, () => renderDashboard(body.closest('section').parentElement, store, 'products')));
  body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openProductForm(products[b.dataset.edit], cats, store, () => renderDashboard(body.closest('section').parentElement, store, 'products'))));
  body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!window.confirm(t('seller.delete_confirm'))) return;
    const { error: delErr } = await sb.from('tj_products').delete().eq('id', b.dataset.del);
    if (delErr) { toast(errText(delErr), 'err'); return; }
    toast(t('seller.product_deleted'));
    loadProducts(body, store);
  }));
}

function openProductForm(product, cats, store, onSaved) {
  const p = product || { price: '', discount_price: '', quantity: 1, unit: 'dona', is_active: true, is_tejam: false, category_id: cats[0]?.id };
  openModal(`
    <div class="modal-head"><h2>${t(product ? 'seller.edit_product' : 'seller.add_product')}</h2>
      <button class="icon-btn" data-close aria-label="${t('common.close')}">${icon('x', 18)}</button></div>
    <form class="form" id="product-form" novalidate>
      <div class="field"><label for="p-name">${t('common.name')}</label>
        <input class="input" id="p-name" name="name" required minlength="2" maxlength="160" value="${esc(p.name || '')}"></div>
      <div class="field"><label for="p-cat">${t('catalog.title')}</label>
        <select class="select" id="p-cat" name="category_id">
          ${cats.map((c) => `<option value="${c.id}" ${c.id === p.category_id ? 'selected' : ''}>${esc(catName(c))}</option>`).join('')}
        </select></div>
      <div class="field"><label for="p-desc">${t('common.description')} <span class="muted">(${t('common.optional')})</span></label>
        <textarea class="textarea" id="p-desc" name="description" maxlength="800">${esc(p.description || '')}</textarea></div>
      <div class="grid-2">
        <div class="field"><label for="p-price">${t('seller.price')}</label>
          <input class="input" id="p-price" name="price" type="number" min="0" step="100" required value="${p.price}"></div>
        <div class="field"><label for="p-dprice">${t('seller.discount_price')}</label>
          <input class="input" id="p-dprice" name="discount_price" type="number" min="0" step="100" value="${p.discount_price ?? ''}"></div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="p-qty">${t('common.quantity')}</label>
          <input class="input" id="p-qty" name="quantity" type="number" min="0" step="1" required value="${p.quantity}"></div>
        <div class="field"><label for="p-unit">${t('common.unit')}</label>
          <input class="input" id="p-unit" name="unit" maxlength="20" value="${esc(p.unit || 'dona')}"></div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="p-exp">${t('common.expires')}</label>
          <input class="input" id="p-exp" name="expires_at" type="date" min="${todayIso()}" value="${p.expires_at || ''}"></div>
        <div class="field"><label for="p-storage">${t('common.storage')}</label>
          <input class="input" id="p-storage" name="storage_condition" maxlength="200" value="${esc(p.storage_condition || '')}"></div>
      </div>
      <div class="field"><label for="p-img">${t('common.image')} <span class="muted">(max 3 MB)</span></label>
        <input class="input" id="p-img" name="image" type="file" accept="image/*">
        ${p.image_url ? `<img src="${esc(p.image_url)}" alt="" style="width:96px;border-radius:12px;margin-top:6px">` : ''}
      </div>
      <div class="row">
        <label class="switch"><input type="checkbox" name="is_tejam" ${p.is_tejam ? 'checked' : ''}> ${t('seller.is_tejam')}</label>
        <label class="switch"><input type="checkbox" name="is_active" ${p.is_active ? 'checked' : ''}> ${t('seller.is_active')}</label>
      </div>
      <div class="field-error" id="p-err"></div>
      <button class="btn btn-block" type="submit">${icon('check', 18)}${t('common.save')}</button>
    </form>`, {
    onMount: (modal, close) => {
      const form = modal.querySelector('#product-form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const err = modal.querySelector('#p-err');
        const price = Number(fd.get('price'));
        const dRaw = String(fd.get('discount_price') || '').trim();
        const discount = dRaw === '' ? null : Number(dRaw);
        const isTejam = fd.get('is_tejam') === 'on';
        const expires = String(fd.get('expires_at') || '') || null;
        let msg = '';
        if (!(price >= 0)) msg = t('common.required');
        else if (discount !== null && (discount < 0 || discount >= price)) msg = t('seller.discount_price') + ' < ' + t('seller.price');
        else if (isTejam && !expires) msg = t('seller.tejam_needs_expiry');
        if (msg) { err.textContent = msg; return; }
        err.textContent = '';

        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const file = fd.get('image');
          let imageUrl = product?.image_url || null;
          if (file && file.size > 0) {
            btn.innerHTML = `${icon('clock', 18)}${t('seller.uploading')}`;
            imageUrl = await uploadImage(sb, state.user.id, file);
          }
          const payload = {
            store_id: store.id,
            name: String(fd.get('name')).trim(),
            category_id: fd.get('category_id'),
            description: String(fd.get('description') || '').trim(),
            price,
            discount_price: discount,
            quantity: Math.max(0, Math.floor(Number(fd.get('quantity')))),
            unit: String(fd.get('unit') || 'dona').trim() || 'dona',
            expires_at: expires,
            storage_condition: String(fd.get('storage_condition') || '').trim(),
            is_tejam: isTejam,
            is_active: fd.get('is_active') === 'on',
            image_url: imageUrl,
          };
          const q = product
            ? sb.from('tj_products').update(payload).eq('id', product.id)
            : sb.from('tj_products').insert(payload);
          const { error } = await q;
          if (error) throw error;
          toast(t('seller.product_saved'));
          close();
          onSaved();
        } catch (ex) {
          err.textContent = errText(ex);
          btn.disabled = false;
          btn.innerHTML = `${icon('check', 18)}${t('common.save')}`;
        }
      });
    },
  });
}

// ---------- Orders ----------
async function loadOrders(body, store) {
  const { data, error } = await sb.from('tj_orders')
    .select('id,status,method,total,saved_amount,contact_phone,delivery_address,note,created_at,tj_order_items(product_name,quantity,line_total)')
    .eq('store_id', store.id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) { body.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  if (!data.length) { body.innerHTML = emptyState('receipt', t('seller.no_orders')); return; }

  body.innerHTML = `<div class="stack">${data.map((o) => `
    <div class="card order-card" data-order="${o.id}">
      <div class="order-head">
        <strong>${formatDate(o.created_at)}</strong>
        ${statusBadge(o.status)}
      </div>
      <div class="small">${t(o.method === 'delivery' ? 'orders.method_delivery' : 'orders.method_pickup')} · ${esc(o.contact_phone)}
        ${o.method === 'delivery' && o.delivery_address ? `<br><span class="muted">${esc(o.delivery_address)}</span>` : ''}
        ${o.note ? `<br><span class="muted">${esc(o.note)}</span>` : ''}
      </div>
      <ul class="small" style="margin:0;padding-left:18px">
        ${o.tj_order_items.map((i) => `<li>${esc(i.product_name)} × ${i.quantity} — ${money(i.line_total)}</li>`).join('')}
      </ul>
      <div class="row spread">
        <span class="bold">${money(o.total)}</span>
        <div class="row" style="justify-content:flex-end">
          ${sellerActions(o).map(([to, label, cls]) => `<button class="${cls} btn-sm" data-to="${to}" data-id="${o.id}">${t(label)}</button>`).join('')}
        </div>
      </div>
    </div>`).join('')}</div>`;

  body.querySelectorAll('[data-to]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.to === 'cancelled' && !window.confirm(t('orders.cancel_confirm'))) return;
    b.disabled = true;
    try {
      await setOrderStatus(b.dataset.id, b.dataset.to);
      toast(t('order.advance_done'));
      loadOrders(body, store);
    } catch (err) {
      toast(errText(err), 'err');
      b.disabled = false;
    }
  }));
}

// ---------- Stats ----------
async function loadStats(body, store) {
  const [completed, impact, active] = await Promise.all([
    sb.from('tj_orders').select('total').eq('store_id', store.id).eq('status', 'completed'),
    sb.from('tj_impact_records').select('units,saved_amount').eq('store_id', store.id),
    sb.from('tj_products').select('id', { count: 'exact', head: true }).eq('store_id', store.id).eq('is_active', true).gt('quantity', 0),
  ]);
  const revenue = (completed.data || []).reduce((s, r) => s + Number(r.total), 0);
  const units = (impact.data || []).reduce((s, r) => s + Number(r.units), 0);
  const saved = (impact.data || []).reduce((s, r) => s + Number(r.saved_amount), 0);
  const tiles = [
    ['chart', t('seller.stat_revenue'), money(revenue)],
    ['receipt', t('seller.stat_completed'), numberFmt(completed.data?.length || 0)],
    ['tag', t('seller.stat_saved'), money(saved)],
    ['leaf', t('seller.stat_units'), numberFmt(units)],
    ['box', t('seller.stat_active'), numberFmt(active.count || 0)],
    ['star', t('seller.stat_rating'), `${Number(store.rating_avg).toFixed(1)} (${store.rating_count})`],
  ];
  body.innerHTML = `<div class="grid-stats">${tiles.map(([i, l, v]) => `
    <div class="card stat"><span class="stat-ico">${icon(i, 20)}</span><span class="stat-val">${esc(v)}</span><span class="stat-lbl">${esc(l)}</span></div>`).join('')}</div>`;
}

// ---------- Store settings ----------
function loadStoreTab(body, store, container) {
  body.innerHTML = storeForm(store);
  bindStoreForm(body, store, async (values) => {
    const { error } = await sb.from('tj_stores').update(values).eq('id', store.id);
    if (error) throw error;
    toast(t('seller.store_saved'));
    const { data } = await sb.from('tj_stores').select('*').eq('id', store.id).single();
    renderDashboard(container, data, 'store');
  });
}
