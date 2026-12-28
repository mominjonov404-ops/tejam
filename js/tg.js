import { sb } from './supabase.js';

export function telegramInitData() {
  return window.Telegram?.WebApp?.initData || '';
}

export async function telegramLogin() {
  const initData = telegramInitData();
  if (!initData) return false;
  try { window.Telegram.WebApp.ready(); window.Telegram.WebApp.expand(); } catch {}
  const res = await fetch('/api/tg-login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ initData }),
  });
  if (!res.ok) return false;
  const { token_hash } = await res.json();
  const { error } = await sb.auth.verifyOtp({ token_hash, type: 'magiclink' });
  return !error;
}
