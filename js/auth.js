import { sb } from './supabase.js';
import { t } from './i18n.js';
import { icon, esc, errText, toast, normalizePhone } from './utils.js';

export const state = { session: null, user: null, profile: null };

export async function loadSession() {
  const { data } = await sb.auth.getSession();
  state.session = data.session;
  state.user = data.session?.user ?? null;
  await refreshProfile();
}

export async function refreshProfile() {
  if (!state.user) { state.profile = null; return; }
  const { data, error } = await sb.from('tj_profiles').select('*').eq('id', state.user.id).maybeSingle();
  state.profile = error ? null : data;
}

export const isLoggedIn = () => Boolean(state.user);
export const hasRole = (role) => state.profile?.role === role;

export async function signIn(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signUp({ email, password, fullName, phone, role, language }) {
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      data: { app: 'tejam', full_name: fullName, phone, role, language },
      emailRedirectTo: window.location.origin + window.location.pathname,
    },
  });
  if (error) throw error;
  return data;
}

export async function signOut() {
  await sb.auth.signOut();
}

export function renderAuth(role = 'customer', tab = 'login') {
  return `
    <section class="view auth-wrap">
      <h1 class="page-title">${t('auth.title')}</h1>
      <p class="page-sub">${t('auth.subtitle')}</p>
      <div class="auth-tabs" role="tablist">
        <button type="button" role="tab" data-tab="login" class="${tab === 'login' ? 'active' : ''}">${t('auth.tab_login')}</button>
        <button type="button" role="tab" data-tab="register" class="${tab === 'register' ? 'active' : ''}">${t('auth.tab_register')}</button>
      </div>

      <form id="auth-form" class="card form" novalidate>
        ${tab === 'register' ? `
          <fieldset class="field" style="border:0;padding:0;margin:0">
            <legend class="label" style="padding:0;margin-bottom:8px">${t('auth.choose_role')}</legend>
            <div class="role-picker">
              ${roleOption('customer', role)}
              ${roleOption('seller', role)}
            </div>
          </fieldset>
          <div class="field">
            <label for="f-name">${t('auth.full_name')}</label>
            <input class="input" id="f-name" name="fullName" autocomplete="name" required minlength="2">
            <div class="field-error" data-err="fullName"></div>
          </div>
          <div class="field">
            <label for="f-phone">${t('auth.phone')}</label>
            <input class="input" id="f-phone" name="phone" type="tel" autocomplete="tel" placeholder="+998 90 123 45 67" required>
            <div class="field-error" data-err="phone"></div>
          </div>
        ` : ''}
        <div class="field">
          <label for="f-email">${t('auth.email')}</label>
          <input class="input" id="f-email" name="email" type="email" autocomplete="email" required>
          <div class="field-error" data-err="email"></div>
        </div>
        <div class="field">
          <label for="f-pass">${t('auth.password')}</label>
          <input class="input" id="f-pass" name="password" type="password" autocomplete="${tab === 'register' ? 'new-password' : 'current-password'}" required minlength="8">
          <div class="field-error" data-err="password"></div>
        </div>
        <div class="notice" id="auth-msg" hidden></div>
        <button class="btn btn-block" type="submit" id="auth-submit">
          ${icon(tab === 'register' ? 'plus' : 'lock', 18)}
          ${tab === 'register' ? t('common.register') : t('common.login')}
        </button>
        ${tab === 'login' ? `<p class="small muted" style="margin:0;text-align:center">${t('auth.forgot_hint')}</p>` : ''}
      </form>
    </section>`;
}

function roleOption(value, selected) {
  const isCustomer = value === 'customer';
  return `
    <label class="role-option ${selected === value ? 'selected' : ''}">
      <input type="radio" name="role" value="${value}" ${selected === value ? 'checked' : ''}>
      ${icon(isCustomer ? 'bag' : 'store', 26)}
      <strong>${t(isCustomer ? 'auth.role_customer' : 'auth.role_seller')}</strong>
      <span>${t(isCustomer ? 'auth.role_customer_text' : 'auth.role_seller_text')}</span>
    </label>`;
}

export function mountAuth(container, { tab = 'login', role = 'customer', onDone }) {
  const form = container.querySelector('#auth-form');
  const msg = container.querySelector('#auth-msg');
  const submit = container.querySelector('#auth-submit');

  container.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      location.hash = `#/auth?tab=${btn.dataset.tab}&role=${role}`;
    });
  });
  container.querySelectorAll('input[name="role"]').forEach((input) => {
    input.addEventListener('change', () => {
      location.hash = `#/auth?tab=register&role=${input.value}`;
    });
  });

  const setError = (field, text) => {
    const el = form.querySelector(`[data-err="${field}"]`);
    const input = form.querySelector(`[name="${field}"]`);
    if (el) el.textContent = text || '';
    if (input) input.setAttribute('aria-invalid', text ? 'true' : 'false');
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    let valid = true;
    ['email', 'password'].forEach((f) => setError(f, ''));
    if (!/^\S+@\S+\.\S+$/.test(data.email || '')) { setError('email', t('common.required')); valid = false; }
    if ((data.password || '').length < 8) { setError('password', t('err.weak_password')); valid = false; }
    if (tab === 'register') {
      if ((data.fullName || '').trim().length < 2) { setError('fullName', t('common.required')); valid = false; }
      if (!normalizePhone(data.phone)) { setError('phone', t('err.phone_required')); valid = false; }
    }
    if (!valid) return;

    submit.disabled = true;
    msg.hidden = true;
    try {
      if (tab === 'login') {
        await signIn(data.email.trim(), data.password);
        toast(t('auth.logged_in'));
        onDone?.();
      } else {
        const res = await signUp({
          email: data.email.trim(),
          password: data.password,
          fullName: data.fullName.trim(),
          phone: normalizePhone(data.phone),
          role: data.role || role,
          language: localStorage.getItem('tejam_lang') || 'uz',
        });
        if (res.session) {
          toast(t('auth.logged_in'));
          onDone?.();
        } else {
          msg.className = 'notice ok';
          msg.textContent = t('auth.registered');
          msg.hidden = false;
        }
      }
    } catch (err) {
      msg.className = 'notice danger';
      msg.innerHTML = `${icon('alert', 18)}<span>${esc(errText(err))}</span>`;
      msg.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
}
