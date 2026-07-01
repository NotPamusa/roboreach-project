"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function GuestButton({
  lang,
  label,
}: {
  lang: string;
  label: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleGuestAccess = async () => {
    setLoading(true);
    const supabase = createClient();
    try {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
      router.push(`/${lang}/my-rovs`);
      router.refresh();
    } catch (err) {
      console.error("Failed anonymous sign-in:", err);
      // Fallback redirect
      router.push(`/${lang}/my-rovs`);
    }
  };

  return (
    <button
      onClick={handleGuestAccess}
      disabled={loading}
      className="inline-flex items-center justify-center gap-2 px-8 py-3 rounded-lg border border-d-border text-d-text-muted hover:text-d-text hover:border-d-border-bright transition-colors text-base cursor-pointer disabled:opacity-50"
    >
      {loading ? (
        <span className="w-4 h-4 border-2 border-d-text-muted border-t-transparent rounded-full animate-spin" />
      ) : (
        label
      )}
    </button>
  );
}
