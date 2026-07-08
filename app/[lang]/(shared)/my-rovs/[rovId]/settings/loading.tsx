/**
 * app/[lang]/(shared)/my-rovs/[rovId]/settings/loading.tsx
 *
 * Instant skeleton for the ROV settings page: a centered card standing in
 * for the settings form (title plus a few labelled fields).
 */

import { Skeleton } from "@/components/ui/skeleton";

export default function RovSettingsLoading() {
  return (
    <div className="flex flex-col flex-1 px-6 py-12 max-w-xl mx-auto w-full justify-center">
      <div className="sys p-8 backdrop-blur-md bg-d-surface/80 border-d-border shadow-2xl flex flex-col gap-6">
        <Skeleton className="h-6 w-48" />

        {/* A few labelled form fields */}
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-2.5 w-24" />
            <Skeleton className="h-9 w-full rounded-md" />
          </div>
        ))}

        <Skeleton className="h-9 w-32 rounded-md self-end" />
      </div>
    </div>
  );
}
