"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

export function EnsureSession({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const supabase = createClient();

  useEffect(() => {
    async function checkAuth() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          const { error } = await supabase.auth.signInAnonymously();
          if (error) throw error;
          router.refresh();
        }
      } catch (err) {
        console.error("Anonymous sign in error:", err);
      } finally {
        setLoading(false);
      }
    }
    checkAuth();
  }, [supabase, router]);

  if (loading) {
    return (
      <div className="flex flex-col flex-1 items-center justify-center bg-d-bg text-d-text-muted text-sm min-h-screen">
        <div className="flex flex-col items-center gap-3">
          <div className="w-6 h-6 border-2 border-d-blue-bright border-t-transparent rounded-full animate-spin" />
          <div className="text-[10px] font-medium tracking-[0.1em] uppercase text-d-text-dim">
            Initializing Session
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
