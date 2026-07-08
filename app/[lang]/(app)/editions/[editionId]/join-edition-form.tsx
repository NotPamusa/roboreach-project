/**
 * app/[lang]/(app)/editions/[editionId]/join-edition-form.tsx
 *
 * Client form that joins the current edition through the join_edition RPC.
 * On success it refreshes the route so the server page re-renders as the
 * member view. RPC failures arrive as PostgREST errors carrying the
 * SQLSTATE raised by the function, which we map to translated messages.
 *
 * The code comparison in the database is an exact, case sensitive match:
 * the input is trimmed but its case is never changed, and mobile
 * autocapitalization is disabled.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

interface JoinEditionFormProps {
  editionId: string;
  labels: {
    codePlaceholder: string;
    joinBtn: string;
    joining: string;
    errorInvalidCode: string;
    errorClosed: string;
    errorExpired: string;
    errorNotFound: string;
    errorAlreadyInEdition: string;
    errorGeneric: string;
  };
}

export function JoinEditionForm({ editionId, labels }: JoinEditionFormProps) {
  const router = useRouter();
  const supabase = createClient();

  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // SQLSTATE codes raised by join_edition in the database.
  const errorByCode: Record<string, string> = {
    P0001: labels.errorClosed,
    P0002: labels.errorExpired,
    P0003: labels.errorInvalidCode,
    P0006: labels.errorNotFound,
    P0008: labels.errorAlreadyInEdition,
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const { error: rpcError } = await supabase.rpc("join_edition", {
      p_edition_id: editionId,
      p_plaintext_code: code.trim(),
    });

    if (rpcError) {
      // Log the raw error so unexpected failures (anything outside the
      // mapped SQLSTATEs) can be diagnosed from the browser console.
      console.error("join_edition failed:", rpcError);
      setError(errorByCode[rpcError.code] ?? labels.errorGeneric);
      setLoading(false);
      return;
    }

    // Keep the button in its loading state while the refreshed server
    // render (the member view) replaces this panel.
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[rgba(139,32,32,0.3)] border border-d-red-bright text-[#f87171] text-sm"
        >
          {error}
        </div>
      )}

      <div className="flex gap-2">
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={labels.codePlaceholder}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="flex-1 sm:max-w-xs bg-[#090e1a] border border-d-border rounded-md px-3 py-2 text-sm tracking-widest text-d-text-muted placeholder:text-d-text-dim placeholder:tracking-normal focus:outline-none focus:border-d-blue-bright focus:text-d-text"
        />
        <button
          type="submit"
          disabled={loading || code.trim().length === 0}
          className="px-4 py-2 rounded-md bg-d-blue hover:bg-[#182a42] border border-d-blue-bright text-[#e0f0ff] hover:text-d-text text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? labels.joining : labels.joinBtn}
        </button>
      </div>
    </form>
  );
}
