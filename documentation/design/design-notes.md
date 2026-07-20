# UI & Design System Notes

This document contains key guidelines and explanations for the RoboReach design system, focusing on how components are styled and built.

## Custom Components & CSS Variables

The RoboReach UI is built around a **custom CSS variable design system** (e.g., `--d-surface`, `--d-border`, `--d-blue`, `--d-blue-bright`). These variables represent our specific "deep-sea" theme.

- **Use Custom Components**: We build custom components (like our `navbar.tsx`, `guest-button.tsx`, etc.) styled directly with our CSS variables to ensure visual consistency with the theme.
- **No Tailwind Tokens for Colors**: Do not rely on generic Tailwind color tokens (like `bg-primary`, `text-secondary-foreground`, etc.) as they do not map to our deep-sea theme variables and will look out of place.

## Component Libraries (shadcn/ui vs Radix)

- **Do not use shadcn/ui styles**: We do not use the generated styles from shadcn/ui (like their default `button.tsx` or `card.tsx`). Those are built on standard Tailwind design tokens and conflict with our CSS variable approach.
- **Radix is available but not yet used**: The `radix-ui` package is installed (pulled in by the shadcn `init`), and the intent is to reach for the **Radix UI primitives** for complex interactive components that need accessibility and keyboard navigation (modals, dropdowns, tooltips, dialogs), styled with our custom CSS variables and none of the shadcn/ui styling layer. As of now, though, nothing in the codebase actually imports Radix — every interactive UI built so far has used a lighter hand-rolled pattern instead: `components/confirm-button.tsx` swaps a button in place rather than opening a dialog (its own header comment notes "the app has no modal component"), and the CUSTOM config picker in `pilot-hud.tsx` is a plain conditionally-rendered panel, not a Radix `Popover`. Reach for Radix only once a component actually needs what it provides (focus trapping, portal rendering, roving tabindex, etc.) rather than by default.
