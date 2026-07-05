# Routing and Layouts Structure

This document explains the Next.js App Router file structure used in RoboReach, specifically focusing on how route groups (`(folders)`) and layouts are organized to support different user flows.

## Route Groups and Layouts

In Next.js, folders wrapped in `(parentheses)` are called **Route Groups**. They do not affect the URL structure (e.g., `/app/[lang]/(app)/home` is accessed via `/[lang]/home`), but they allow us to share a common `layout.tsx` among a specific set of pages.

Our application is divided into several main sections:

### 1. `(app)/` — Authenticated Users
- **URL Impact**: None.
- **Purpose**: Any page inside `(app)/` automatically gets the layout for authenticated users, which includes the main `<Navbar>` and the `<BubblesLayer>` background.
- **Contents**: Currently contains the `/home` page. As more protected pages are added (e.g., profile, settings), they will be placed here to inherit the authenticated shell.

### 2. `(guest)/` — Anonymous / Guest Users
- **URL Impact**: None.
- **Purpose**: Guest users (who sign in anonymously via Supabase) require a different layout. This layout provides a `<GuestNavbar>`, a `<Footer>`, and the `<EnsureSession>` wrapper to guarantee an anonymous session exists before rendering.
- **Contents**: Includes the `/my-rovs` page, where guests can view and claim their ROVs before registering for a full account.

### 3. `(auth)/` — Authentication Pages
- **URL Impact**: None.
- **Purpose**: Contains pages related to authentication, such as `/login`. It provides a layout specific to auth flows, generally without the complex navigation of the main app.

### 4. `pilot/` — Bare Route (No Group)
- **URL Impact**: `/[lang]/pilot/[rovId]`
- **Purpose**: The pilot HUD is an immersive, full-screen interface. It explicitly does **not** belong in `(app)` or `(guest)` because it shouldn't have a Navbar, Footer, or background bubbles. It sits directly in the `[lang]` folder so it only uses the root `layout.tsx` with zero additional UI chrome.

## Shared Page Components

When a page needs to appear in multiple layout contexts (e.g., the `my-rovs` page needs to be accessible to both guests and fully authenticated users), we avoid duplicating the page logic.

Instead, we use a **shared page component** pattern:

1. **Extract UI**: The actual page logic and UI are extracted into a shared component inside the `components/` directory (e.g., `components/my-rovs-page.tsx`).
2. **Thin Wrappers**: We create thin `page.tsx` wrapper files inside the respective route groups.

### Example Structure:
```text
components/
  my-rovs-page.tsx        ← Core UI logic lives here

app/[lang]/
  (app)/
    my-rovs/
      page.tsx            ← Renders <MyRovsPage />, inherits authenticated Navbar
  (guest)/
    my-rovs/
      page.tsx            ← Renders <MyRovsPage />, inherits GuestNavbar + EnsureSession
```

The shared `<MyRovsPage />` component can accept the user's session state as a prop to conditionally render features (e.g., allowing authenticated users to join an edition, while restricting guests to just viewing the ROV). This ensures a single source of truth for the UI while respecting the different layout shells.
