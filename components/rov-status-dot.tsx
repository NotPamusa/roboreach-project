/**
 * components/rov-status-dot.tsx
 *
 * A client component that subscribes to Supabase Realtime changes
 * on the 'rovs' table for a specific ROV's 'online' column.
 * It renders a pulsing green dot when online and a static red dot when offline.
 */

"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

interface RovStatusDotProps {
  rovId: string;
  initialOnline: boolean;
  className?: string;
}

export function RovStatusDot({
  rovId,
  initialOnline,
  className,
}: RovStatusDotProps) {
  const [online, setOnline] = useState(initialOnline);

  useEffect(() => {
    const supabase = createClient();

    // Subscribe to UPDATE changes for this specific ROV ID
    const channel = supabase
      .channel(`rov-status-${rovId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "rovs",
          filter: `id=eq.${rovId}`,
        },
        (payload: { new: { online?: boolean } | null }) => {
          console.log(`[Realtime] Received UPDATE payload for ROV ${rovId}:`, payload);
          if (payload.new && typeof payload.new.online === "boolean") {
            setOnline(payload.new.online);
          }
        }
      )
      .subscribe((status) => {
        console.log(`[Realtime] Subscription status for ROV ${rovId}:`, status);
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [rovId]);

  return (
    <span className={cn("relative flex h-2 w-2", className)}>
      {online ? (
        <>
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-d-green-bright opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2 w-2 bg-d-green-bright"></span>
        </>
      ) : (
        <span className="relative inline-flex rounded-full h-2 w-2 bg-d-red-bright"></span>
      )}
    </span>
  );
}
