/**
 * app/[lang]/(shared)/my-rovs/loading.tsx
 *
 * Instant skeleton for the personal ROVs page: a centered narrow card with
 * a title and a couple of ROV rows, matching my-rovs/page.tsx.
 */

import { Skeleton } from "@/components/ui/skeleton";

export default function MyRovsLoading() {
  return (
    <div className="flex flex-col flex-1 px-6 py-12 max-w-lg mx-auto w-full justify-center">
      <div className="sys p-8 backdrop-blur-md bg-d-surface/80 border-d-border shadow-2xl flex flex-col gap-6">
        {/* Title */}
        <Skeleton className="h-6 w-40 mx-auto" />

        {/* A couple of ROV rows */}
        <div className="flex flex-col gap-3">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-2.5 w-2.5 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-7 w-7 rounded-md" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
