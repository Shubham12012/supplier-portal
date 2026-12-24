export const AUTH_EXPIRED_EVENT = 'supplier_portal_auth_expired';

/**
 * Thin wrapper around fetch() that logs the user out automatically
 * whenever an authenticated API call returns 401 (expired/invalid token).
 */
export async function apiFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status === 401) {
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  }
  return res;
}
