# Routing and Layouts Structure

This document explains the Next.js App Router file structure used in RoboReach, specifically focusing on how route groups (`(folders)`) and layouts are organized to support different user flows.

## Route Groups and Layouts

In Next.js, folders wrapped in `(parentheses)` are called **Route Groups**. They do not affect the URL structure (e.g., `/app/[lang]/(app)/home` is accessed via `/[lang]/home`), but they allow us to share a common `layout.tsx` among a specific set of pages.

Our application is divided into several main sections:

### 1. `(app)/` — Authenticated Users
- **URL Impact**: None.
- **Purpose**: Any page inside `(app)/` automatically gets the layout for authenticated users (`(app)/layout.tsx`), which includes the main `<Navbar>` and the `<BubblesLayer>` background (no footer).
- **Contents**: The full-account pages: `/home`, `/editions` (and its `[editionId]`, `manage`, and `teams/[teamId]` sub-routes), `/my-team`, and `/teaching`.

### 2. `(shared)/` — Guests and Full Accounts
- **URL Impact**: None.
- **Purpose**: Pages that both guests and full accounts can reach. Rather than a separate guest route group, a **single** `(shared)/layout.tsx` detects the visitor server-side and adapts the chrome: a full account gets the regular `<Navbar>` (no `<EnsureSession>`), while a guest (anonymous, or no session yet) gets `<GuestNavbar>` plus the `<EnsureSession>` wrapper that provisions the anonymous Supabase session before rendering. Both variants get the `<BubblesLayer>` background and a `<Footer>`.
- **Contents**: `/my-rovs` (and its `[rovId]/settings` sub-route), where a guest views and claims their ROV before registering for a full account, and `/pilot-controls`, the controls editor.

### 3. `(auth)/` — Authentication Pages
- **URL Impact**: None.
- **Purpose**: Contains pages related to authentication, such as `/login`. It provides a layout specific to auth flows, generally without the complex navigation of the main app.

### 4. `pilot/` — Bare Route (No Group)
- **URL Impact**: `/[lang]/pilot/[rovId]`
- **Purpose**: The pilot HUD is an immersive, full-screen interface. It explicitly does **not** belong in `(app)` or `(guest)` because it shouldn't have a Navbar, Footer, or background bubbles. It sits directly in the `[lang]` folder so it only uses the root `layout.tsx` with zero additional UI chrome.

## Pages shared between guests and full accounts

When a page needs to work for both guests and fully authenticated users (e.g., `/my-rovs` and `/pilot-controls`), we do **not** duplicate the page under two route groups. Instead, the page lives once inside the `(shared)/` group, and the single `(shared)/layout.tsx` handles the difference in chrome.

The layout detects the visitor server-side (the same check `proxy.ts` uses) and branches:

```text
app/[lang]/(shared)/
  layout.tsx              ← detects full user vs guest, swaps Navbar/GuestNavbar,
                            wraps guests in <EnsureSession>, adds Footer + Bubbles
  my-rovs/
    page.tsx              ← one page, rendered under whichever shell the layout chose
    [rovId]/settings/
      page.tsx
  pilot-controls/
    page.tsx
```

```ts
// (shared)/layout.tsx — the branch that adapts the shell
const user = await getCachedUser();
const isFullUser =
  !!user &&
  user.is_anonymous !== true &&
  user.app_metadata?.provider !== "anonymous";

// isFullUser ? <Navbar> : <GuestNavbar> inside <EnsureSession>
```

This keeps a single source of truth for the page (no duplicated `page.tsx`, no shared `components/*-page.tsx` wrapper) while still giving guests and full accounts the right navigation shell.
