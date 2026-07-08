/**
 * app/[lang]/(app)/editions/[editionId]/loading.tsx
 *
 * Instant skeleton for the edition detail page: header with chips, then a
 * teams section (a grid of team cards).
 */

import { Skeleton, SkeletonHeader } from "@/components/ui/skeleton";

export default function EditionDetailLoading() {
  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <SkeletonHeader titleWidth="w-64" />

      {/* Teams section label */}
      <Skeleton className="h-2.5 w-24" />

      {/* Grid of team cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-lg p-4 flex items-center justify-between gap-3"
            style={{
              background: "var(--d-card)",
              border: "0.5px solid var(--d-border)",
            }}
          >
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-12" />
          </div>
        ))}
      </div>
    </div>
  );
}
