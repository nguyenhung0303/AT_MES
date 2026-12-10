import { API_BASE } from './config';

const TOKEN_KEY = 'mes.token';
const USER_KEY = 'mes.user';

export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const getUser = () => { try { return localStorage.getItem(USER_KEY); } catch { return null; } };

export function setSession(token: string, user: string) {
  try { localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(USER_KEY, user); } catch { /* bỏ qua */ }
}
export function clearSession() {
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); } catch { /* bỏ qua */ }
}
const ADMINS = ['admin_dev'];
export const isAdmin = () => ADMINS.includes((getUser() ?? '').toLowerCase());
// fetch tự gắn token; hết hạn/sai token thì đưa về trang đăng nhập
export async function apiFetch(url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401 && !url.endsWith('/auth/login')) {
    clearSession();
    window.location.href = '/login';
  }
  return res;
}

export async function login(username: string, password: string) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || 'Đăng nhập thất bại');
  setSession(body.token, body.username);
}