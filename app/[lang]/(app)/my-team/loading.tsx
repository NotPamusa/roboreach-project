/**
 * app/[lang]/(app)/my-team/loading.tsx
 *
 * Instant skeleton for the "my team" page. This route usually redirects
 * team members straight to their team page, so the skeleton mirrors the
 * empty-state variant: header plus a centered call-to-action card.
 */

import { Skeleton, SkeletonHeader } from "@/components/ui/skeleton";

export default function MyTeamLoading() {
  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-6">
      <SkeletonHeader titleWidth="w-48" />

      <div
        className="rounded-lg p-8 flex flex-col items-center text-center gap-4"
        style={{
          background: "var(--d-card)",
          border: "0.5px solid var(--d-border)",
        }}
      >
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-9 w-40 rounded-md" />
      </div>
    </div>
  );
}
