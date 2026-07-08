/**
 * app/[lang]/editions/[editionId]/project/loading.tsx
 *
 * Instant skeleton for the project / join-code projector page. This route
 * lives outside the (app) layout and paints its own bubbles background, so
 * the skeleton renders one too. Shapes mirror the large centered header and
 * the grid of tutorial steps.
 */

import { Skeleton } from "@/components/ui/skeleton";
import { BubblesLayer } from "@/components/bubbles-layer";

export default function ProjectLoading() {
  return (
    <div className="flex flex-col flex-1 relative overflow-hidden">
      <BubblesLayer />

      <main className="relative z-10 flex-1 flex flex-col items-center gap-8 px-6 py-10 overflow-auto">
        {/* Brand and edition header */}
        <header className="flex flex-col items-center gap-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-12 w-80 max-w-full" />
        </header>

        {/* Grid of tutorial steps */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 w-full max-w-4xl">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-3">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="w-full aspect-video rounded-lg" />
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
