/**
 * app/[lang]/(app)/editions/[editionId]/teams/[teamId]/loading.tsx
 *
 * Instant skeleton for a team detail page: header, a members list, and the
 * team's ROVs.
 */

import { Skeleton, SkeletonHeader, SkeletonCard } from "@/components/ui/skeleton";

export default function TeamDetailLoading() {
  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <SkeletonHeader titleWidth="w-56" />

      {/* Members and ROVs columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <SkeletonCard rows={4} />
        <div
          className="rounded-lg p-4 flex flex-col gap-3"
          style={{
            background: "var(--d-card)",
            border: "0.5px solid var(--d-border)",
          }}
        >
          <Skeleton className="h-2.5 w-20" />
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-2">
              <Skeleton className="h-2.5 w-2.5 rounded-full" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
