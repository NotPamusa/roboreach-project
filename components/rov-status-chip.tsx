/**
 * components/rov-status-chip.tsx
 *
 * A client component that subscribes to Supabase Realtime changes
 * on the 'rovs' table for a specific ROV's 'online' column.
 * It renders a StatusChip that updates dynamically in real time.
 */

"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

interface RovStatusChipProps {
  rovId: string;
  initialOnline: boolean;
  onlineLabel: string;
  offlineLabel: string;
}

export function RovStatusChip({
  rovId,
  initialOnline,
  onlineLabel,
  offlineLabel,
}: RovStatusChipProps) {
  const [online, setOnline] = useState(initialOnline);

  useEffect(() => {
    const supabase = createClient();

    const channel = supabase
      .channel(`rov-chip-${rovId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "rovs",
          filter: `id=eq.${rovId}`,
        },
        (payload: { new: { online?: boolean } | null }) => {
          if (payload.new && typeof payload.new.online === "boolean") {
            setOnline(payload.new.online);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [rovId]);

  return (
    <span
      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium"
      style={
        online
          ? {
              background: "rgba(58, 216, 120, 0.12)",
              color: "var(--d-green-bright)",
              border: "0.5px solid rgba(58, 216, 120, 0.25)",
            }
          : {
              background: "rgba(90, 132, 168, 0.12)",
              color: "var(--d-text-muted)",
              border: "0.5px solid var(--d-border)",
            }
      }
    >
      <span
        className="w-1.5 h-1.5 rounded-full bg-current"
        style={
          online
            ? { animation: "pulse-dot 1.4s ease-in-out infinite" }
            : undefined
        }
      />
      {online ? onlineLabel : offlineLabel}
    </span>
  );
}
