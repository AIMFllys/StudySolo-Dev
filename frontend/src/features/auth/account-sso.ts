export type AccountAuthAction = 'login' | 'register' | 'forgot-password';

export const ACCOUNT_CLIENT_ID = 'studysolo-web';
export const ACCOUNT_URL = process.env.NEXT_PUBLIC_ACCOUNT_URL || 'https://account.1037solo.com';
export const ENABLE_LOCAL_AUTH_FALLBACK = process.env.NEXT_PUBLIC_ENABLE_LOCAL_AUTH_FALLBACK === 'true';

function getAppOrigin(): string {
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }
  return process.env.NEXT_PUBLIC_STUDYSOLO_URL || 'https://studysolo.1037solo.com';
}

export function sanitizeLocalRedirect(next?: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) {
    return '/workspace';
  }
  return next;
}

export function buildAccountAuthUrl(action: AccountAuthAction, next?: string | null): string {
  const accountUrl = new URL(`/${action}`, ACCOUNT_URL);
  const redirectUrl = new URL(sanitizeLocalRedirect(next), getAppOrigin());

  accountUrl.searchParams.set('client_id', ACCOUNT_CLIENT_ID);
  accountUrl.searchParams.set('redirect', redirectUrl.toString());
  return accountUrl.toString();
}

export function redirectToAccountAuth(action: AccountAuthAction, next?: string | null): void {
  if (typeof window === 'undefined') return;
  window.location.assign(buildAccountAuthUrl(action, next));
}
