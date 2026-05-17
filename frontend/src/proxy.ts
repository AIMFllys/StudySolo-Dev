import { NextResponse, type NextRequest } from 'next/server';

const ACCOUNT_URL = process.env.NEXT_PUBLIC_ACCOUNT_URL || 'https://account.1037solo.com';
const ENABLE_LOCAL_AUTH_FALLBACK = process.env.NEXT_PUBLIC_ENABLE_LOCAL_AUTH_FALLBACK === 'true';
const ACCOUNT_CLIENT_ID = 'studysolo-web';

/**
 * Route guard middleware:
 * - /c/* (private canvas): requires access_token cookie
 * - /workspace/* (dashboard): requires access_token cookie
 * - /s/* (shared public): accessible by anyone
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get('access_token')?.value;

  const protectedPrefixes = ['/c/', '/workspace'];
  const isProtected = protectedPrefixes.some((p) => pathname.startsWith(p));

  if (isProtected && !token) {
    const nextPath = `${pathname}${request.nextUrl.search}`;
    if (ENABLE_LOCAL_AUTH_FALLBACK) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('next', nextPath);
      return NextResponse.redirect(loginUrl);
    }

    const loginUrl = new URL('/login', ACCOUNT_URL);
    loginUrl.searchParams.set('client_id', ACCOUNT_CLIENT_ID);
    loginUrl.searchParams.set('redirect', new URL(nextPath, request.url).toString());
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/c/:path*', '/workspace/:path*'],
};
