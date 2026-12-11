const TOKEN_KEY = 'wayone_staff_token';

export const getStaffToken = () => localStorage.getItem(TOKEN_KEY);
export const setStaffToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

/** Staff-app API client (separate token from the admin portal), based at /api/app. */
export async function staffApi(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getStaffToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`/api/app${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('Cannot reach the server. Check your connection.');
  }
  if (res.status === 401 && path !== '/login') {
    setStaffToken(null);
    window.dispatchEvent(new Event('staff:logout'));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
