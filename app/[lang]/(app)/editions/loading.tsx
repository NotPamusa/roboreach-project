/**
 * app/[lang]/(app)/editions/loading.tsx
 *
 * Instant skeleton for the editions browse page: header, an optional
 * "your edition" banner, and a list of edition rows.
 */

import { Skeleton, SkeletonHeader } from "@/components/ui/skeleton";

export default function EditionsLoading() {
  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <SkeletonHeader titleWidth="w-56" />

      {/* A few edition rows */}
      <div className="flex flex-col gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-lg p-4 flex items-center gap-4"
            style={{
              background: "var(--d-card)",
              border: "0.5px solid var(--d-border)",
            }}
          >
            <div className="flex-1 flex flex-col gap-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/4" />
            </div>
            <Skeleton className="h-8 w-20 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}
