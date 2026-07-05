# UI & Design System Notes

This document contains key guidelines and explanations for the RoboReach design system, focusing on how components are styled and built.

## Custom Components & CSS Variables

The RoboReach UI is built around a **custom CSS variable design system** (e.g., `--d-surface`, `--d-border`, `--d-blue`, `--d-blue-bright`). These variables represent our specific "deep-sea" theme.

- **Use Custom Components**: We build custom components (like our `navbar.tsx`, `guest-button.tsx`, etc.) styled directly with our CSS variables to ensure visual consistency with the theme.
- **No Tailwind Tokens for Colors**: Do not rely on generic Tailwind color tokens (like `bg-primary`, `text-secondary-foreground`, etc.) as they do not map to our deep-sea theme variables and will look out of place.

## Component Libraries (shadcn/ui vs Radix)

- **Do not use shadcn/ui styles**: We do not use the generated styles from shadcn/ui (like their default `button.tsx` or `card.tsx`). Those are built on standard Tailwind design tokens and conflict with our CSS variable approach.
- **Use Radix Primitives for complex UI**: For complex interactive components that require accessibility and keyboard navigation (e.g., modals, dropdowns, tooltips, dialogs), we pull in the **Radix UI primitives** directly. We then style those raw primitives using our custom CSS variables, without any of the shadcn/ui styling layer.
