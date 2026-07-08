/**
 * app/[lang]/(app)/teaching/loading.tsx
 *
 * Instant skeleton for the teaching dashboard: header plus a list of
 * edition cards with member counts.
 */

import { Skeleton, SkeletonHeader } from "@/components/ui/skeleton";

export default function TeachingLoading() {
  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <SkeletonHeader titleWidth="w-56" />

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
            <div className="flex-1 flex flex-col gap-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-3 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
