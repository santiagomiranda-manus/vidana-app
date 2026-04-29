import { NextRequest, NextResponse } from 'next/server';

// Routes accessible without a session cookie
const PUBLIC_PATH_PREFIXES = ['/login', '/signup', '/reset-password', '/survey', '/order/signup', '/privacidad', '/terminos', '/po-confirm'];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === '/' || PUBLIC_PATH_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(prefix + '/'))) {
    return NextResponse.next();
  }

  // NOTE: This is a presence check, not a security boundary.
  // `vidana_session` is a non-empty marker cookie set by client-side login flows
  // after Firebase Auth succeeds. It is NOT a verified session token — the value
  // is just `'1'`. Real authentication is enforced at the Firestore Security
  // Rules layer and by client-side route guards that read Firebase Auth state
  // directly. The middleware only exists to keep unauthenticated users from
  // landing on app shells before the client-side guard kicks in.
  // Do not add length or entropy checks here without also issuing a real
  // signed/verified session cookie (e.g. firebase-admin verifySessionCookie).
  const session = request.cookies.get('vidana_session');
  if (!session?.value) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }
  return NextResponse.next();
}

export const config = {
  // Simplified matcher without nested groups — compatible with Next.js Turbopack.
  // Public route exclusions (login, survey, etc.) are handled in the function above.
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|api|public).*)',
  ],
};
