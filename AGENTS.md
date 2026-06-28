<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

# Design choices

Deep-sea like. 
Every color name has a physical world anchor: Ocean blue, Bioluminescent green, Warning amber, Emergency red. This makes the system teachable and memorable. Those mappings stay consistent across every page.
The surface depth scale (four steps from near-black to slightly-less-black) creates hierarchy without introducing new colors. The primary surface #0d1a2e is the deep ocean floor; cards float above it. This is one consistent metaphor running through every surface in the app.
Typography uses only two weights (400 and 500), and labels use tracked uppercase at 10px to feel like instrument readouts — a detail borrowed from real dive computers and avionic dashboards. That tracked-uppercase style appears on the section labels throughout the pilot view and should carry across every page.

Throughout the entire page, the deep-sea page background should have low opacity air bubbles of different sizes rising randomly.

See @documentation/design/design_example.html for example on coloring and section styles (it's only an example though, and designs are ultimately decided per-page)

# Database

Supabase, used for data storage and authentication.
Students (users) don't create their own accounts, the account credentials are given to them by a teacher. These accounts are generated with the username being "u" + 7 digits (uXXXXXXX). Students start at u1XXXXXX and count up. Teachers at u2XXXXXX and the same.

All supabase-related actions are done manually through the web app, I do nothing through cli or terminal. Migrations are kept in the @supabase/migrations/ folder for context. For now, all development is done on the production database.

# Language

Default locale: **ca** (Catalan). Supported locales: `ca`, `en`, `es`.

All routes live under `app/[lang]/`. The `proxy.ts` at the project root detects locale from a `NEXT_LOCALE` cookie (set by the language switcher), then `Accept-Language` header, defaulting to `ca`. Bare URLs (e.g. `/home`) redirect to `/{locale}/home`.

All user-facing strings go in the JSON dictionaries at `app/[lang]/dictionaries/{ca,en,es}.json`. Pages load translations via `getDictionary(lang)` from `app/[lang]/dictionaries.ts` (server-only — no client JS cost). Use namespaced keys matching the page/component (e.g. `dict.home.title`).

When adding a new page, add its translation keys to **all three** dictionary files. When adding a new string to an existing page, add it to all three.

The `<LanguageSwitcher>` component (`components/language-switcher.tsx`) is a client component that sets the cookie and navigates. Include it in any nav/header.


# General notes

Never try to install libraries or packages or anything similar yourself, as the sandbox environment will block you. Ask me to review and run the commands manually instead.

All code generated must be clearly commented and explained.



<!-- END:nextjs-agent-rules -->
