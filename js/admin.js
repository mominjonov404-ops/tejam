import { sb } from './supabase.js';
import { t } from './i18n.js';
import { state, isLoggedIn, hasRole } from './auth.js';
import { icon, esc, money, numberFmt, formatDate, toast, errText, skeleton, emptyState } from './utils.js';
import { statusBadge } from './orders.js';

// The UI is only a convenience. Every action below is enforced by RLS and by
// tj_guard_* triggers that check public.tj_is_admin() on the server.
export async function viewAdmin(container) {
  if (!isLoggedIn()) { location.hash = '#/auth?tab=login'; toast(t('auth.login_required'), 'err'); return; }
  if (!hasRole('admin')) { toast(t('admin.denied'), 'err'); location.hash = '#/account'; return; }

  container.innerHTML = `
    <section class="view">
      <h1 class="page-title">${t('admin.title')}</h1>
      <div class="seg mt" role="tablist" style="flex-wrap:wrap" id="admin-tabs">
        ${[['stats', 'admin.stats'], ['stores', 'admin.stores'], ['products', 'admin.products'], ['reports', 'admin.reports'], ['users', 'admin.users'], ['orders', 'admin.orders'], ['logs', 'admin.logs'], ['settings', 'admin.settings']]
          .map(([k, l]) => `<button type="button" role="tab" data-tab="${k}">${t(l)}</button>`).join('')}
      </div>
      <div class="mt" id="admin-body">${skeleton(2)}</div>
    </section>`;

  container.querySelectorAll('#admin-tabs [data-tab]').forEach((b) =>
    b.addEventListener('click', () => showTab(container, b.dataset.tab)));
  showTab(container, 'stats');
}

function showTab(container, tab) {
  container.querySelectorAll('#admin-tabs [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  const body = container.querySelector('#admin-body');
  body.innerHTML = skeleton(2);
  const loaders = { stats: loadStats, stores: loadStores, products: loadProducts, reports: loadReports, users: loadUsers, orders: loadOrders, logs: loadLogs, settings: loadSettings };
  loaders[tab](body, container);
}

async function loadStats(body) {
  const count = (q) => q.then(({ count: c, error }) => { if (error) throw error; return c || 0; });
  try {
    const [users, approved, pending, orders, completed] = await Promise.all([
      count(sb.from('tj_profiles').select('id', { count: 'exact', head: true })),
      count(sb.from('tj_stores').select('id', { count: 'exact', head: true }).eq('is_approved', true).eq('is_blocked', false)),
      count(sb.from('tj_stores').select('id', { count: 'exact', head: true }).eq('is_approved', false).eq('is_blocked', false)),
      count(sb.from('tj_orders').select('id', { count: 'exact', head: true })),
      sb.from('tj_orders').select('total').eq('status', 'completed'),
    ]);
    const revenue = (completed.data || []).reduce((s, r) => s + Number(r.total), 0);
    const impact = await sb.rpc('tj_public_stats');
    const tiles = [
      ['box', t('admin.stat_users'), numberFmt(users)],
      ['store', t('admin.stat_stores'), numberFmt(approved)],
      ['clock', t('admin.stat_pending'), numberFmt(pending)],
      ['receipt', t('admin.stat_orders'), numberFmt(orders)],
      ['chart', t('seller.stat_revenue'), money(revenue)],
      ['tag', t('seller.stat_saved'), money(impact.data?.saved_amount || 0)],
    ];
    body.innerHTML = `<div class="grid-stats">${tiles.map(([i, l, v]) => `
      <div class="card stat"><span class="stat-ico">${icon(i, 20)}</span><span class="stat-val">${esc(v)}</span><span class="stat-lbl">${esc(l)}</span></div>`).join('')}</div>`;
  } catch (err) {
    body.innerHTML = `<div class="notice danger">${esc(errText(err))}</div>`;
  }
}

async function loadStores(body, container) {
  const { data, error } = await sb.from('tj_stores')
    .select('id,name,region,phone,store_type,is_approved,is_blocked,created_at,owner_id')
    .order('created_at', { ascending: false }).limit(200);
  if (error) { body.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  body.innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>${t('seller.store_name')}</th><th>${t('common.region')}</th><th>${t('common.phone')}</th><th>${t('common.status')}</th><th></th></tr></thead>
      <tbody>
        ${data.map((s) => `<tr>
          <td><strong>${esc(s.name)}</strong><div class="small muted">${esc(s.store_type)} · ${formatDate(s.created_at)}</div></td>
          <td>${esc(s.region)}</td>
          <td>${esc(s.phone)}</td>
          <td>${s.is_blocked ? `<span class="status rejected">${t('admin.block')}</span>`
              : s.is_approved ? `<span class="status completed">${t('admin.stat_stores')}</span>`
              : `<span class="status pending">${t('admin.stat_pending')}</span>`}</td>
          <td><div class="row" style="flex-wrap:nowrap">
            ${!s.is_approved && !s.is_blocked ? `<button class="btn btn-sm" data-approve="${s.id}">${t('admin.approve')}</button>` : ''}
            <button class="btn btn-sm ${s.is_blocked ? 'btn-ghost' : 'btn-danger'}" data-block="${s.id}" data-val="${!s.is_blocked}">
              ${s.is_blocked ? t('admin.unblock') : t('admin.block')}</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table></div>`;

  body.querySelectorAll('[data-approve]').forEach((b) => b.addEventListener('click', () => moderate(container, b.dataset.approve, { is_approved: true, is_blocked: false })));
  body.querySelectorAll('[data-block]').forEach((b) => b.addEventListener('click', () => moderate(container, b.dataset.block, { is_blocked: b.dataset.val === 'true' })));
}

async function moderate(container, id, patch) {
  const { error } = await sb.from('tj_stores').update(patch).eq('id', id);
  if (error) { toast(errText(error), 'err'); return; }
  toast(t('common.saved'));
  showTab(container, 'stores');
}

async function loadUsers(body) {
  const { data, error } = await sb.from('tj_profiles')
    .select('id,full_name,phone,role,language,created_at')
    .order('created_at', { ascending: false }).limit(200);
  if (error) { body.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  body.innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>${t('auth.full_name')}</th><th>${t('common.phone')}</th><th>${t('admin.role_change')}</th><th>${t('common.date')}</th></tr></thead>
      <tbody>
        ${data.map((u) => `<tr>
          <td><strong>${esc(u.full_name || '—')}</strong>${u.id === state.user.id ? ' <span class="tag">you</span>' : ''}</td>
          <td>${esc(u.phone || '—')}</td>
          <td>${u.role === 'admin'
            ? `<span class="tag green">${t('common.role_admin')}</span>`
            : `<select class="select" style="min-height:38px;padding:6px 10px" data-role="${u.id}" aria-label="${t('admin.role_change')}">
                <option value="customer" ${u.role === 'customer' ? 'selected' : ''}>${t('common.role_customer')}</option>
                <option value="seller" ${u.role === 'seller' ? 'selected' : ''}>${t('common.role_seller')}</option>
              </select>`}</td>
          <td class="small muted">${formatDate(u.created_at)}</td>
        </tr>`).join('')}
      </tbody>
    </table></div>`;

  body.querySelectorAll('[data-role]').forEach((sel) => sel.addEventListener('change', async () => {
    const { error: upErr } = await sb.from('tj_profiles').update({ role: sel.value }).eq('id', sel.dataset.role);
    if (upErr) { toast(errText(upErr), 'err'); return; }
    toast(t('common.saved'));
  }));
}

async function loadOrders(body) {
  const { data, error } = await sb.from('tj_orders')
    .select('id,status,method,total,created_at,tj_stores(name)')
    .order('created_at', { ascending: false }).limit(200);
  if (error) { body.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  body.innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>${t('common.date')}</th><th>${t('seller.store_name')}</th><th>${t('common.status')}</th><th>${t('common.total')}</th></tr></thead>
      <tbody>${data.map((o) => `<tr>
        <td class="small">${formatDate(o.created_at)}</td>
        <td>${esc(o.tj_stores?.name || '')}</td>
        <td>${statusBadge(o.status)}</td>
        <td>${money(o.total)}</td>
      </tr>`).join('')}</tbody>
    </table></div>`;
}

async function loadSettings(body) {
  const { data, error } = await sb.from('tj_settings').select('commission_percent').eq('id', 1).single();
  if (error) { body.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  body.innerHTML = `
    <form class="card form" id="settings-form" style="max-width:420px">
      <div class="field"><label for="commission">${t('admin.commission')}</label>
        <input class="input" id="commission" type="number" min="0" max="100" step="0.5" value="${data.commission_percent}" required></div>
      <button class="btn" type="submit">${icon('check', 18)}${t('common.save')}</button>
    </form>`;
  body.querySelector('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = Number(e.currentTarget.elements.commission.value);
    const { error: upErr } = await sb.from('tj_settings').update({ commission_percent: value }).eq('id', 1);
    if (upErr) { toast(errText(upErr), 'err'); return; }
    toast(t('admin.saved'));
  });
}

async function loadProducts(body) {
  const { data, error } = await sb.from('tj_products')
    .select('id,name,price,quantity,is_active,is_tejam,expires_at,tj_stores(name)')
    .order('created_at', { ascending: false }).limit(200);
  if (error) { body.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  body.innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>${t('common.name')}</th><th>${t('seller.store_name')}</th><th>${t('common.price')}</th><th>${t('common.status')}</th><th></th></tr></thead>
      <tbody>${data.map((p) => `<tr>
        <td><strong>${esc(p.name)}</strong>${p.is_tejam ? ' <span class="tag amber">TEJAM</span>' : ''}</td>
        <td>${esc(p.tj_stores?.name || '')}</td>
        <td>${money(p.price)}</td>
        <td>${p.is_active ? `<span class="tag green">${t('seller.is_active')}</span>` : `<span class="tag red">${t('seller.is_inactive')}</span>`}</td>
        <td><div class="row" style="flex-wrap:nowrap">
          <button class="btn btn-sm ${p.is_active ? 'btn-ghost' : ''}" data-toggle-product="${p.id}" data-val="${!p.is_active}">
            ${p.is_active ? t('admin.hide') : t('admin.show')}</button>
          <button class="icon-btn" data-del-product="${p.id}" aria-label="${t('common.delete')}">${icon('trash', 18)}</button>
        </div></td>
      </tr>`).join('')}</tbody>
    </table></div>`;

  body.querySelectorAll('[data-toggle-product]').forEach((b) => b.addEventListener('click', async () => {
    const { error: upErr } = await sb.from('tj_products').update({ is_active: b.dataset.val === 'true' }).eq('id', b.dataset.toggleProduct);
    if (upErr) { toast(errText(upErr), 'err'); return; }
    toast(t('common.saved'));
    loadProducts(body);
  }));
  body.querySelectorAll('[data-del-product]').forEach((b) => b.addEventListener('click', async () => {
    if (!window.confirm(t('admin.delete_product_confirm'))) return;
    const { error: delErr } = await sb.from('tj_products').delete().eq('id', b.dataset.delProduct);
    if (delErr) { toast(errText(delErr), 'err'); return; }
    toast(t('seller.product_deleted'));
    loadProducts(body);
  }));
}

async function loadReports(body) {
  const { data, error } = await sb.from('tj_reports')
    .select('id,target_type,target_id,reason,status,admin_note,created_at')
    .order('created_at', { ascending: false }).limit(200);
  if (error) { body.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  if (!data.length) { body.innerHTML = emptyState('shield', t('admin.no_reports')); return; }
  body.innerHTML = `<div class="stack">${data.map((r) => `
    <div class="card order-card">
      <div class="order-head">
        <strong>${t('admin.target_' + r.target_type)}</strong>
        <span class="status ${r.status === 'open' ? 'pending' : r.status === 'resolved' ? 'completed' : 'cancelled'}">${t('admin.report_' + r.status)}</span>
      </div>
      <div class="small">${formatDate(r.created_at)} · <code class="small">${esc(r.target_id)}</code></div>
      <p style="margin:0">${esc(r.reason)}</p>
      ${r.admin_note ? `<p class="small muted" style="margin:0">${esc(r.admin_note)}</p>` : ''}
      ${r.status === 'open' ? `<div class="row" style="justify-content:flex-end">
        <button class="btn btn-ghost btn-sm" data-report="${r.id}" data-status="dismissed">${t('admin.report_dismiss')}</button>
        <button class="btn btn-sm" data-report="${r.id}" data-status="resolved">${t('admin.report_resolve')}</button>
      </div>` : ''}
    </div>`).join('')}</div>`;

  body.querySelectorAll('[data-report]').forEach((b) => b.addEventListener('click', async () => {
    const { error: upErr } = await sb.from('tj_reports').update({ status: b.dataset.status }).eq('id', b.dataset.report);
    if (upErr) { toast(errText(upErr), 'err'); return; }
    toast(t('common.saved'));
    loadReports(body);
  }));
}

async function loadLogs(body) {
  const { data, error } = await sb.from('tj_audit_logs')
    .select('id,action,target_table,target_id,details,created_at')
    .order('created_at', { ascending: false }).limit(200);
  if (error) { body.innerHTML = `<div class="notice danger">${esc(errText(error))}</div>`; return; }
  if (!data.length) { body.innerHTML = emptyState('list', t('admin.no_logs')); return; }
  body.innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>${t('common.date')}</th><th>${t('admin.log_action')}</th><th>${t('admin.log_target')}</th><th>${t('admin.log_details')}</th></tr></thead>
      <tbody>${data.map((l) => `<tr>
        <td class="small">${formatDate(l.created_at)}</td>
        <td><strong>${esc(t('admin.action_' + l.action))}</strong></td>
        <td class="small">${esc(l.target_table)}<div class="muted"><code>${esc(l.target_id)}</code></div></td>
        <td class="small">${esc(JSON.stringify(l.details))}</td>
      </tr>`).join('')}</tbody>
    </table></div>`;
}
