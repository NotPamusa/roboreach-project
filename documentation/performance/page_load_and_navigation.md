# Page Load and Navigation Performance

This document explains the changes made to speed up page-to-page navigation and to make the remaining wait feel shorter. It covers what was changed, where, and the reasoning behind each change, so future work in this area builds on the same approach instead of re-discovering it.

## 1. The problem

Before these changes, every navigation to a data-heavy page blocked on a full server round trip. Concretely:

*   Almost every route under `app/[lang]/` sets `export const dynamic = "force-dynamic"` and `export const revalidate = 0`, so nothing is cached or statically generated. Every navigation always re-runs its Supabase queries from scratch.
*   There was no `loading.tsx` anywhere and no `<Suspense>` boundaries. Next.js could not show any instant feedback on navigation, so the user saw the old page frozen in place until the entire new page (including the navbar) finished rendering on the server.
*   The `<Navbar>` (rendered by both the `(app)` and `(shared)` layouts) independently fetched the current user and their `profiles` row on every single navigation. Several pages fetched the exact same user and profile again inside the page body. A single click could trigger 2-3 redundant round trips to Supabase for identical data.
*   The pilot page's video players (`WhepPlayer` for WebRTC, `MjpegCanvas` for the ROV's onboard camera) were imported at the top of the client-side HUD bundle with no code-splitting, even though neither does anything useful until the HUD actually mounts and a camera is selected.

Two kinds of fixes came out of this: fixes that reduce the actual amount of work done per navigation, and fixes that make the remaining wait feel instant even though the underlying data fetch still takes the same amount of time.

## 2. Real load-time reductions

### 2.1 Deduplicating Supabase queries with `React.cache()`

**File**: `lib/supabase/queries.ts`

This module exports `getServerClient`, `getCachedUser`, and `getCachedProfile`, each wrapped in React's `cache()` function.

`cache()` memoizes a function's result for the duration of a single server render pass (one request). If two different Server Components in the same request tree call `getCachedUser()`, the first call does the actual network round trip to Supabase Auth, and the second call gets the same resolved value for free, with no additional request. This does **not** cache anything across requests or navigations. A fresh navigation always re-validates the session and re-fetches the profile, so data freshness and Row Level Security (RLS) behavior are unchanged from before.

Why this matters here specifically: `<Navbar>` (rendered by the layout) and most page bodies both need "who is the current user" and "what is their role/username." Before this change, that was two separate `auth.getUser()` calls and two separate `profiles` queries per navigation, doing identical work. After this change, it is one of each per navigation, shared between the layout and the page.

`components/navbar.tsx` and all ten data-heavy pages (`home`, `editions`, `editions/[editionId]`, `editions/[editionId]/manage`, `editions/[editionId]/teams/[teamId]`, `my-team`, `teaching`, `editions/[editionId]/project`, `my-rovs`, `my-rovs/[rovId]/settings`) were updated to call `getCachedUser()` / `getCachedProfile()` instead of running their own `auth.getUser()` and `profiles` queries.

**Why `React.cache()` and not something heavier** (like `unstable_cache` or a database-level cache): the goal here is only to avoid *duplicate work within a single request*, not to serve stale data across requests. `React.cache()` is the smallest tool that solves exactly that problem, with no risk of showing outdated role/permission data.

### 2.2 Code-splitting the pilot page's video players

**File**: `app/[lang]/pilot/[rovId]/pilot-hud.tsx`

`WhepPlayer` and `MjpegCanvas` are now loaded through `next/dynamic(..., { ssr: false })` instead of a normal top-level import. Both components are pure client-side players (WebRTC and Canvas APIs respectively) that render nothing meaningful during server-side rendering, so disabling SSR for them is safe and removes their code from the part of the pilot route's bundle that has to be ready before the HUD can paint anything at all. The `StreamStatus` type is still imported normally as a type-only import, since types have no runtime cost and are erased at compile time.

Note: these two components are only ever imported from the pilot route, so they were already excluded from every *other* page's bundle by Next's normal per-route code splitting. The benefit of this change is narrower than "shrinks every page" — it defers the video-player code within the pilot route itself until the HUD mounts, rather than bundling it in from the first paint.

### 2.3 What was deliberately left unchanged

The blanket `force-dynamic` / `revalidate = 0` on every route was **not** touched. Relaxing it (e.g. allowing a short revalidation window for edition metadata) could reduce load further, but it also risks serving stale data in a context where staleness has real consequences — a teacher needs to see the current join code and roster immediately after changing them, not a cached version. This is flagged here as a possible follow-up, not something to do casually.

## 3. Making the remaining wait feel shorter

Even after the reductions above, a navigation still requires at least one Supabase round trip. The following changes do not make that round trip faster; they make the interval between click and content feel shorter and more responsive.

### 3.1 `loading.tsx` on every data-heavy route

**Files**: one `loading.tsx` alongside each of the ten routes listed in 2.1, plus `app/[lang]/editions/[editionId]/project/loading.tsx`.

Next.js's App Router has a special file convention: a `loading.tsx` placed next to a `page.tsx` is automatically used as the fallback for a `<Suspense>` boundary that Next wraps around that page. Concretely this means:

*   The fallback is prefetched, so it can be shown **immediately** when the user clicks a link, before the server has even started running the destination page's data fetches.
*   The old page is not held hostage waiting for the new page's data. Navigation is interruptible.
*   Once the real page's data resolves, its HTML streams in and replaces the fallback.

This project had zero `loading.tsx` files before this change, meaning zero routes got this behavior. Adding one per route was the single highest-leverage change for perceived speed, because it is what actually triggers Next's built-in streaming/instant-fallback machinery — everything else in this document is secondary to this.

Each `loading.tsx` is not a generic spinner. It is a skeleton built from placeholder blocks shaped and sized like that specific page's real content (its header, its card grid, its list rows), so that when the real content swaps in, nothing visually jumps around (this avoids Cumulative Layout Shift). The skeleton building blocks live in `components/ui/skeleton.tsx`:

*   `<Skeleton>` — a single placeholder rectangle with the shimmer animation.
*   `<SkeletonHeader>` — the tracked-uppercase-label-plus-title header shape used at the top of most pages.
*   `<SkeletonCard>` — a bordered card containing a few text-line placeholders, for list-style content.

The shimmer itself (`.skeleton` class, `@keyframes skeleton-shimmer`) lives in `app/globals.css`. It is a low-contrast sweep in the design system's bioluminescent blue, matching the "instrument readout" restraint described in the design guidelines, rather than a bright generic loading animation. It also respects `prefers-reduced-motion` by falling back to a static tint.

### 3.2 Streaming the navbar's identity-dependent parts

**File**: `components/navbar.tsx`

Because `<Navbar>` is rendered by the layout (`(app)/layout.tsx`, `(shared)/layout.tsx`), it sits **outside** any individual page's `loading.tsx` boundary — a page's `loading.tsx` only wraps that page's own segment, not the shared layout around it. This meant that even after adding `loading.tsx` everywhere, the navbar's own session/profile lookup could still block the entire visible shell (logo, nav links, everything) on a fresh session.

The navbar was restructured so the parts that do not depend on the session (logo, Home link, My ROVs link, language switcher) render synchronously as part of the static shell, and the parts that do depend on the session (role-based nav links, the "Teaching"/"Admin" links, the logout button, the avatar and role badge) are pulled into small async Server Components (`RoleNavItems`, `StaffNavItems`, `IdentityRail`) each wrapped in its own `<Suspense>`. The avatar's fallback (`IdentityFallback`) reserves the same 28px footprint as the real avatar circle, so the right side of the bar doesn't shift width when the real identity streams in.

The practical effect: the navbar's logo and static links appear immediately on every navigation, and only the identity-dependent pieces show a brief placeholder while the (now-deduplicated, see 2.1) session lookup resolves.

## 4. What this does not do: Cache Components / `unstable_instant`

Next.js 16 (the version this project uses) ships an experimental "Cache Components" system (`cacheComponents: true` in `next.config.ts`, plus the `unstable_instant` route export and `"use cache"` directive) that can produce genuinely **instant** client-side navigations — the next page's static shell is prerendered and served with zero network latency, with only the truly dynamic parts streaming in afterward.

This was deliberately **not** adopted here. It is a documented `draft` feature, it requires restructuring how every route accesses dynamic data (`params`, `cookies()`, Supabase calls) relative to `<Suspense>` boundaries, and it would touch the session-driven, RLS-gated pages in this app far more invasively than the changes above. The `loading.tsx` + `<Suspense>` approach documented here uses only stable, non-experimental Next.js APIs and gets most of the perceived-speed benefit (instant visual feedback, no frozen page) without that risk.

If a future pass wants to pursue true instant navigation, start by reading `node_modules/next/dist/docs/01-app/02-guides/instant-navigation.md` in this repo (matches the installed Next.js version exactly) before writing any code, since the API is easy to misuse in a way that silently blocks navigation instead of speeding it up.

## 5. Where to look when adding a new page

*   If the new page fetches its own user/profile, use `getCachedUser()` / `getCachedProfile()` from `lib/supabase/queries.ts` instead of calling `supabase.auth.getUser()` directly, so it shares the request-scoped cache with the navbar.
*   Add a `loading.tsx` next to the new `page.tsx`. Shape it after the page's actual layout using `<Skeleton>`, `<SkeletonHeader>`, and `<SkeletonCard>` from `components/ui/skeleton.tsx` — don't ship a generic spinner.
*   If the new page imports something client-only and heavy (a video player, a map, a chart library) that doesn't need to render during SSR, use `next/dynamic(() => import(...), { ssr: false })` for it, following the pattern in `pilot-hud.tsx`.
