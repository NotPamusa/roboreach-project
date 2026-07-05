import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { match } from "@formatjs/intl-localematcher";
import Negotiator from "negotiator";
import { locales, defaultLocale, LOCALE_COOKIE } from "./lib/i18n";
import { updateSession } from "./lib/supabase/middleware";

function getLocale(request: NextRequest): string {
  // 1. Check cookie for user preference
  const cookieLocale = request.cookies.get(LOCALE_COOKIE)?.value;
  if (cookieLocale && (locales as readonly string[]).includes(cookieLocale)) {
    return cookieLocale;
  }

  // 2. Negotiate from Accept-Language header
  const negotiatorHeaders: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    negotiatorHeaders[key] = value;
  });

  const languages = new Negotiator({ headers: negotiatorHeaders }).languages();
  return match(languages, [...locales], defaultLocale);
}

export async function proxy(request: NextRequest) {
  // 1. Update supabase session
  const { supabaseResponse, user } = await updateSession(request);
  
  const { pathname } = request.nextUrl;
  
  // 2. Auth protection
  const pathnameWithoutLocale = pathname.replace(/^\/[a-z]{2}(\/|$)/, '/');
  const path = pathnameWithoutLocale === '/' ? '/' : pathnameWithoutLocale;
  
  const isPublicRoute = path === '/' || path.startsWith('/login');
  const isGuestRoute = path.startsWith('/my-rovs') || path.startsWith('/pilot');
  const isAnonymous = user ? (user.is_anonymous === true || user.app_metadata?.provider === "anonymous") : false;
  
  if (!user) {
    if (!isPublicRoute && !isGuestRoute) {
      const localeMatch = pathname.match(/^\/([a-z]{2})(\/|$)/);
      const localePrefix = localeMatch ? `/${localeMatch[1]}` : '';
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = `${localePrefix}/login`;
      return NextResponse.redirect(redirectUrl);
    }
  } else {
    if (isAnonymous) {
      // Guest users cannot access private routes (/home, /admin)
      if (!isPublicRoute && !isGuestRoute) {
        const localeMatch = pathname.match(/^\/([a-z]{2})(\/|$)/);
        const localePrefix = localeMatch ? `/${localeMatch[1]}` : '';
        const redirectUrl = request.nextUrl.clone();
        redirectUrl.pathname = `${localePrefix}/my-rovs`;
        return NextResponse.redirect(redirectUrl);
      }
    } else {
      // Full users trying to access landing/login are redirected to /home.
      // /my-rovs is intentionally allowed: full accounts manage their
      // personal ROVs there too (the (shared) layout adapts the navbar).
      if (isPublicRoute) {
        const localeMatch = pathname.match(/^\/([a-z]{2})(\/|$)/);
        const localePrefix = localeMatch ? `/${localeMatch[1]}` : '';
        const redirectUrl = request.nextUrl.clone();
        redirectUrl.pathname = `${localePrefix}/home`;
        return NextResponse.redirect(redirectUrl);
      }
    }
  }

  // 3. Handle i18n routing
  const pathnameHasLocale = locales.some(
    (locale) => pathname.startsWith(`/${locale}/`) || pathname === `/${locale}`
  );
  
  if (!pathnameHasLocale) {
    // Redirect to the detected locale
    const locale = getLocale(request);
    request.nextUrl.pathname = `/${locale}${pathname}`;
    const redirectResponse = NextResponse.redirect(request.nextUrl);
    
    // Copy auth cookies to the redirect response
    const authCookies = supabaseResponse.cookies.getAll();
    authCookies.forEach(cookie => {
      redirectResponse.cookies.set(cookie.name, cookie.value, cookie);
    });
    return redirectResponse;
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    // Skip internal paths (_next), api routes, static assets, and metadata files
    "/((?!api|_next/static|_next/image|icons|favicon.ico|icon.png|sitemap.xml|robots.txt|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico)$).*)",
  ],
};
