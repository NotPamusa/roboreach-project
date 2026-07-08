/**
 * components/ui/skeleton.tsx
 *
 * A single placeholder block used to build loading skeletons. The deep-sea
 * shimmer (a faint bioluminescent sheen sweeping across the card color) is
 * defined by the `.skeleton` class in globals.css, so this component is just
 * a thin styled div. It respects prefers-reduced-motion via that same class.
 *
 * Server-compatible (no client JS) so it can be used directly inside
 * loading.tsx files, which Next renders as the instant Suspense fallback.
 *
 * Usage: compose several <Skeleton> blocks sized to mirror the real content
 * of a given page, so the layout does not shift when the content swaps in.
 *   <Skeleton className="h-4 w-32" />
 */

export function Skeleton({
  className = "",
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={`skeleton ${className}`}
      style={style}
      aria-hidden="true"
    />
  );
}

/**
 * The page-header skeleton shared by most routes: a tracked SectionLabel
 * placeholder above a larger title placeholder. Matches the
 * `<SectionLabel>…</SectionLabel><h1>…</h1>` header used across the app.
 */
export function SkeletonHeader({
  labelWidth = "w-24",
  titleWidth = "w-48",
}: {
  labelWidth?: string;
  titleWidth?: string;
}) {
  return (
    <header className="flex flex-col gap-2">
      <Skeleton className={`h-2.5 ${labelWidth}`} />
      <Skeleton className={`h-5 ${titleWidth}`} />
    </header>
  );
}

/**
 * A card placeholder shaped like the app's standard bordered card, holding a
 * few text-line skeletons. `rows` controls how many lines are drawn.
 */
export function SkeletonCard({
  rows = 3,
  className = "",
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div
      className={`rounded-lg p-4 flex flex-col gap-3 ${className}`}
      style={{
        background: "var(--d-card)",
        border: "0.5px solid var(--d-border)",
      }}
    >
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton
          key={i}
          className={`h-4 ${i === 0 ? "w-1/2" : i % 2 ? "w-3/4" : "w-2/3"}`}
        />
      ))}
    </div>
  );
}
