/**
 * app/[lang]/(app)/home/loading.tsx
 *
 * Instant loading skeleton for the home hub. Next renders this as the
 * Suspense fallback the moment the user navigates here, then swaps in the
 * real page when its Supabase queries resolve. The block shapes mirror
 * home/page.tsx (greeting header, hero card, three navigation cards) so the
 * layout does not shift when the content arrives.
 */

import { Skeleton } from "@/components/ui/skeleton";

export default function HomeLoading() {
  return (
    <div className="flex flex-col flex-1 w-full max-w-5xl mx-auto px-6 py-10 gap-8">
      {/* Greeting header: tracked label + username */}
      <header className="flex flex-col gap-2">
        <Skeleton className="h-2.5 w-24" />
        <Skeleton className="h-5 w-40" />
      </header>

      {/* Hero card */}
      <section>
        <div
          className="rounded-lg p-5 flex flex-col gap-4"
          style={{
            background: "var(--d-card)",
            border: "0.5px solid var(--d-border)",
          }}
        >
          <Skeleton className="h-2.5 w-28" />
          <div className="flex items-center gap-3">
            <div className="flex-1 flex flex-col gap-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-9 w-32 rounded-md" />
          </div>
        </div>
      </section>

      {/* Three navigation cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="rounded-lg p-4 flex flex-col gap-3"
            style={{
              background: "var(--d-card)",
              border: "0.5px solid var(--d-border)",
            }}
          >
            <Skeleton className="h-2.5 w-20" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ))}
      </section>
    </div>
  );
}
