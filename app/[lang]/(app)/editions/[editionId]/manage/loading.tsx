/**
 * app/[lang]/(app)/editions/[editionId]/manage/loading.tsx
 *
 * Instant skeleton for the edition management page: header, a join-code /
 * settings card, and a members + teams area.
 */

import { Skeleton, SkeletonHeader, SkeletonCard } from "@/components/ui/skeleton";

export default function ManageEditionLoading() {
  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <SkeletonHeader titleWidth="w-64" />

      {/* Join-code / settings card */}
      <div
        className="rounded-lg p-5 flex flex-col gap-4"
        style={{
          background: "var(--d-card)",
          border: "0.5px solid var(--d-border)",
        }}
      >
        <Skeleton className="h-2.5 w-28" />
        <div className="flex items-center gap-3">
          <Skeleton className="h-8 flex-1" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
      </div>

      {/* Members and teams columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <SkeletonCard rows={5} />
        <SkeletonCard rows={5} />
      </div>
    </div>
  );
}
